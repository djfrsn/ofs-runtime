/**
 * Machine-wide coordination between runtime processes on one `$OFS_HOME`, in a small SQLite
 * database (`$OFS_HOME/runtime.db`, every change in a `BEGIN IMMEDIATE` transaction):
 *
 * - **Run slots.** At most `limits.parallelRuns` tasks run at the same time on the machine, and
 *   at most a factory's share for one factory. A runner holds a slot only while it runs a task
 *   (a task waiting at a gate holds none). Each slot names its process and is kept alive by a
 *   heartbeat; a slot whose process is gone, or whose heartbeat stopped, is taken over.
 * - **The `ofs start` lock and heartbeat.** One long-running runtime process per `$OFS_HOME`.
 *   Other commands read its heartbeat to know whether one is alive.
 * - **The request to stop.** `ofs stop` writes it for the process that holds the lock, and that
 *   process looks for it: a signal would end a process at once on Windows.
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { actorIn, type Actor } from "../exec/actor.js";
import { ofsHome } from "../exec/home.js";

export interface MachineTiming {
  /** A slot or runtime heartbeat older than this is stale. Default 60 s. */
  staleMs?: number;
  /** How often holders renew their heartbeat. Default `staleMs / 4`. */
  heartbeatMs?: number;
  now?: () => number;
}

/** True when a process with this pid exists (EPERM: it exists but belongs to someone else). */
export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && "code" in error && error.code === "EPERM";
  }
}

export interface SlotHolder {
  owner: string;
  pid: number;
  factoryId: string;
  taskId: string;
  acquiredAt: number;
  heartbeatAt: number;
}

export interface RuntimeProcessInfo {
  pid: number;
  startedAt: number;
  heartbeatAt: number;
  alive: boolean;
}

export interface Held {
  release(): void;
}

/** How a runtime process is asked to stop: after the steps that run now, or at once. */
export type StopHow = "after-steps" | "now";

/** The `ofs start` lock as its holder has it. */
interface HeldRuntime extends Held {
  /** What `ofs stop` asked of this process so far. */
  stopAsked(): StopHow | undefined;
  /** Who asked it; undefined when nobody did, or the request does not say. */
  stopActor(): Actor | undefined;
}

/** What came of asking the runtime process to stop. */
type StopAsked =
  /** No process is recorded. */
  | { kind: "none" }
  /** One is recorded, but no process has its id any more. */
  | { kind: "gone"; pid: number }
  /** A process with its id runs, but its heartbeat stopped: it hangs, or the id is another's by now. */
  | { kind: "stalled"; pid: number }
  /** It runs a version that does not look for the request. */
  | { kind: "deaf"; pid: number }
  /** The request is written; `steps` is how many steps the process ran then. */
  | { kind: "asked"; pid: number; owner: string; steps: number };

/** Where a process that was asked to stop is. `silent`: it exists, but its heartbeat stopped. */
type StopProgress = "running" | "silent" | "dead" | "released";

/** The `ofs start` lock: held, or not taken because a live process (the holder) has it. */
interface RuntimeLock {
  held?: HeldRuntime;
  holder?: RuntimeProcessInfo;
}

/** A row of `slots` (every column NOT NULL), read as a `SlotHolder`. */
const slotRowSchema = z
  .object({
    owner: z.coerce.string(),
    pid: z.coerce.number(),
    factory_id: z.coerce.string(),
    task_id: z.coerce.string(),
    acquired_at: z.coerce.number(),
    heartbeat_at: z.coerce.number(),
  })
  .transform(
    (r): SlotHolder => ({
      owner: r.owner,
      pid: r.pid,
      factoryId: r.factory_id,
      taskId: r.task_id,
      acquiredAt: r.acquired_at,
      heartbeatAt: r.heartbeat_at,
    }),
  );

const slotRowsSchema = z.array(slotRowSchema);

/** The columns of `slots` that say whether a slot is stale. */
const slotLivenessRowsSchema = z.array(
  z.object({
    owner: z.coerce.string(),
    pid: z.coerce.number(),
    heartbeat_at: z.coerce.number(),
  }),
);

/** The `start` row of `processes` (every column NOT NULL), when there is one. */
const processRowSchema = z
  .object({
    pid: z.coerce.number(),
    started_at: z.coerce.number(),
    heartbeat_at: z.coerce.number(),
  })
  .optional();

/** The owner of the `start` row. */
const ownerRowSchema = z.object({ owner: z.coerce.string() });

/** What a runtime process was asked; it has a row from the moment it holds the lock. */
const stopRowSchema = z
  .object({ how: z.enum(["after-steps", "now"]).nullable() })
  .optional();

/** Who asked, as JSON in `stop_actors`: a table of its own, so an older `runtime.db` needs no change. */
const stopActorRowSchema = z.object({ actor: z.string() }).optional();

/** The result of a `SELECT COUNT(*) AS n`. */
const countRowSchema = z.object({ n: z.coerce.number() });

/** A request for a run slot: the task, the machine's limit and the factory's share of it. */
export interface SlotRequest {
  factoryId: string;
  taskId: string;
  limit: number;
  share?: number;
}

/** A slot request; `share` is left out when the factory has none. */
export function slotRequest(
  factoryId: string,
  taskId: string,
  limit: number,
  share: number | undefined,
): SlotRequest {
  const request: SlotRequest = { factoryId, taskId, limit };
  if (share !== undefined) request.share = share;
  return request;
}

export class MachineState {
  readonly staleMs: number;
  readonly heartbeatMs: number;
  private readonly now: () => number;
  private readonly db: DatabaseSync;

  private constructor(db: DatabaseSync, timing: MachineTiming) {
    this.db = db;
    this.staleMs = timing.staleMs ?? 60_000;
    this.heartbeatMs =
      timing.heartbeatMs ?? Math.max(10, Math.floor(this.staleMs / 4));
    this.now = timing.now ?? Date.now;
  }

  static open(
    env: NodeJS.ProcessEnv = process.env,
    timing: MachineTiming = {},
  ): MachineState {
    const home = ofsHome(env);
    mkdirSync(home, { recursive: true });
    const db = new DatabaseSync(join(home, "runtime.db"), { timeout: 5000 });
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS slots (
        owner TEXT PRIMARY KEY, pid INTEGER NOT NULL, factory_id TEXT NOT NULL, task_id TEXT NOT NULL,
        acquired_at INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS processes (
        name TEXT PRIMARY KEY, owner TEXT NOT NULL, pid INTEGER NOT NULL,
        started_at INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS stop_requests (owner TEXT PRIMARY KEY, how TEXT);
      CREATE TABLE IF NOT EXISTS stop_actors (owner TEXT PRIMARY KEY, actor TEXT NOT NULL);
    `);
    return new MachineState(db, timing);
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }

  private tx<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw error;
    }
  }

  private stale(pid: number, heartbeatAt: number): boolean {
    return !pidAlive(pid) || heartbeatAt < this.now() - this.staleMs;
  }

  private heartbeat(sql: string, owner: string): NodeJS.Timeout {
    const timer = setInterval(() => {
      try {
        this.db.prepare(sql).run(this.now(), owner);
      } catch {
        // busy or closed: the next beat tries again
      }
    }, this.heartbeatMs);
    timer.unref();
    return timer;
  }

  // -------------------------------------------------------------------------
  // Slots
  // -------------------------------------------------------------------------

  /** Live slot holders (stale ones are left out). */
  slots(): SlotHolder[] {
    const rows = slotRowsSchema.parse(
      this.db.prepare("SELECT * FROM slots ORDER BY acquired_at").all(),
    );
    return rows.filter((s) => !this.stale(s.pid, s.heartbeatAt));
  }

  /** Takes a slot if one is free (and the factory is under its share). Stale slots are freed first. */
  tryAcquireSlot(request: SlotRequest): (Held & { owner: string }) | undefined {
    const owner = randomUUID();
    const taken = this.tx(() => {
      const held = slotLivenessRowsSchema.parse(
        this.db.prepare("SELECT owner, pid, heartbeat_at FROM slots").all(),
      );
      for (const s of held) {
        if (this.stale(s.pid, s.heartbeat_at))
          this.db.prepare("DELETE FROM slots WHERE owner = ?").run(s.owner);
      }
      const total = countRowSchema.parse(
        this.db.prepare("SELECT COUNT(*) AS n FROM slots").get(),
      ).n;
      if (total >= request.limit) return false;
      if (request.share !== undefined) {
        const mine = countRowSchema.parse(
          this.db
            .prepare("SELECT COUNT(*) AS n FROM slots WHERE factory_id = ?")
            .get(request.factoryId),
        ).n;
        if (mine >= request.share) return false;
      }
      const now = this.now();
      this.db
        .prepare(
          "INSERT INTO slots (owner, pid, factory_id, task_id, acquired_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(owner, process.pid, request.factoryId, request.taskId, now, now);
      return true;
    });
    if (!taken) return undefined;
    const timer = this.heartbeat(
      "UPDATE slots SET heartbeat_at = ? WHERE owner = ?",
      owner,
    );
    return {
      owner,
      release: () => {
        clearInterval(timer);
        try {
          this.db.prepare("DELETE FROM slots WHERE owner = ?").run(owner);
        } catch {
          // closed: the slot goes stale and is taken over
        }
      },
    };
  }

  // -------------------------------------------------------------------------
  // The runtime process (`ofs start`)
  // -------------------------------------------------------------------------

  runtimeProcess(): RuntimeProcessInfo | undefined {
    const r = processRowSchema.parse(
      this.db.prepare("SELECT * FROM processes WHERE name = 'start'").get(),
    );
    if (!r) return undefined;
    return {
      pid: r.pid,
      startedAt: r.started_at,
      heartbeatAt: r.heartbeat_at,
      alive: !this.stale(r.pid, r.heartbeat_at),
    };
  }

  /** Takes the `ofs start` lock, or returns undefined (with the holder) when a live process holds it. */
  acquireRuntimeLock(): RuntimeLock {
    const owner = randomUUID();
    const holder = this.tx(() => {
      const current = this.runtimeProcess();
      if (current?.alive) return current;
      const now = this.now();
      this.db
        .prepare(
          `INSERT INTO processes (name, owner, pid, started_at, heartbeat_at) VALUES ('start', ?, ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET owner = excluded.owner, pid = excluded.pid,
             started_at = excluded.started_at, heartbeat_at = excluded.heartbeat_at`,
        )
        .run(owner, process.pid, now, now);
      // The row says that this process looks for a request; one for an earlier process is dropped.
      this.db.exec("DELETE FROM stop_requests; DELETE FROM stop_actors");
      this.db
        .prepare("INSERT INTO stop_requests (owner, how) VALUES (?, NULL)")
        .run(owner);
      return undefined;
    });
    if (holder) return { holder };
    const timer = this.heartbeat(
      "UPDATE processes SET heartbeat_at = ? WHERE owner = ? AND name = 'start'",
      owner,
    );
    return {
      held: {
        stopAsked: () => this.stopAsked(owner),
        stopActor: () => this.stopActor(owner),
        release: () => {
          clearInterval(timer);
          try {
            this.db
              .prepare(
                "DELETE FROM processes WHERE name = 'start' AND owner = ?",
              )
              .run(owner);
          } catch {
            // closed: the heartbeat goes stale
          }
        },
      },
    };
  }

  /** What was asked of the process that holds or held the lock as `owner`, until the next one takes it. */
  stopAsked(owner: string): StopHow | undefined {
    try {
      const row = stopRowSchema.parse(
        this.db
          .prepare("SELECT how FROM stop_requests WHERE owner = ?")
          .get(owner),
      );
      return row?.how ?? undefined;
    } catch {
      return undefined; // busy or closed: the next look tries again
    }
  }

  /** Who asked the process that holds the lock as `owner` to stop, when the request says so. */
  private stopActor(owner: string): Actor | undefined {
    try {
      const row = stopActorRowSchema.parse(
        this.db
          .prepare("SELECT actor FROM stop_actors WHERE owner = ?")
          .get(owner),
      );
      return row === undefined ? undefined : actorIn(JSON.parse(row.actor));
    } catch {
      return undefined; // busy, closed or not readable: the stop itself does not depend on it
    }
  }

  /**
   * Asks the live runtime process to stop. A request to stop at once is never weakened. `actor` is
   * kept when this request changes what was asked: the first one, or one that asks for more.
   */
  askToStop(how: StopHow, actor?: Actor): StopAsked {
    return this.tx((): StopAsked => {
      const current = this.runtimeProcess();
      if (current === undefined) return { kind: "none" };
      const { pid } = current;
      if (!pidAlive(pid)) return { kind: "gone", pid };
      if (!current.alive) return { kind: "stalled", pid };
      const { owner } = ownerRowSchema.parse(
        this.db
          .prepare("SELECT owner FROM processes WHERE name = 'start'")
          .get(),
      );
      const before = this.stopAsked(owner);
      const written = this.db
        .prepare(
          "UPDATE stop_requests SET how = CASE WHEN how = 'now' THEN how ELSE ? END WHERE owner = ?",
        )
        .run(how, owner);
      if (Number(written.changes) === 0) return { kind: "deaf", pid };
      const more = before === "after-steps" && how === "now";
      if (actor !== undefined && (before === undefined || more))
        this.db
          .prepare("REPLACE INTO stop_actors (owner, actor) VALUES (?, ?)")
          .run(owner, JSON.stringify(actor));
      const steps = this.slots().filter((s) => s.pid === pid).length;
      return { kind: "asked", pid, owner, steps };
    });
  }

  /** Where the process that holds or held the lock as `owner` is. */
  stopProgress(owner: string): StopProgress {
    const row = processRowSchema.parse(
      this.db
        .prepare("SELECT * FROM processes WHERE name = 'start' AND owner = ?")
        .get(owner),
    );
    if (row === undefined) return "released";
    if (!pidAlive(row.pid)) return "dead";
    return this.stale(row.pid, row.heartbeat_at) ? "silent" : "running";
  }
}

/** What `readMachineStatus` reports: live run slots and whether an `ofs start` process is alive. */
export interface MachineStatus {
  /** False when `runtime.db` does not exist yet (nothing has run on this home). */
  present: boolean;
  /** Live slot holders (stale ones left out). */
  slots: SlotHolder[];
  runtimeProcess?: RuntimeProcessInfo;
}

/**
 * Reads `runtime.db` read-only (no folder, no table, no pragma, no write): the live run slots and
 * the `ofs start` process. A missing file or table reads as empty.
 */
export function readMachineStatus(
  env: NodeJS.ProcessEnv = process.env,
  timing: MachineTiming = {},
): MachineStatus {
  const file = join(ofsHome(env), "runtime.db");
  if (!existsSync(file)) return { present: false, slots: [] };
  const staleMs = timing.staleMs ?? 60_000;
  const now = (timing.now ?? Date.now)();
  const stale = (pid: number, heartbeatAt: number) =>
    !pidAlive(pid) || heartbeatAt < now - staleMs;
  const db = new DatabaseSync(file, { readOnly: true, timeout: 2000 });
  try {
    const has = (name: string) =>
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?",
        )
        .get(name) !== undefined;
    const slots: SlotHolder[] = has("slots")
      ? slotRowsSchema
          .parse(db.prepare("SELECT * FROM slots ORDER BY acquired_at").all())
          .filter((s) => !stale(s.pid, s.heartbeatAt))
      : [];
    const out: MachineStatus = { present: true, slots };
    const r = has("processes")
      ? processRowSchema.parse(
          db.prepare("SELECT * FROM processes WHERE name = 'start'").get(),
        )
      : undefined;
    if (r) {
      out.runtimeProcess = {
        pid: r.pid,
        startedAt: r.started_at,
        heartbeatAt: r.heartbeat_at,
        alive: !stale(r.pid, r.heartbeat_at),
      };
    }
    return out;
  } finally {
    db.close();
  }
}
