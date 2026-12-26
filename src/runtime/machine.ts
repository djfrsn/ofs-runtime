/**
 * Machine-wide coordination between runners on one `$OFS_HOME`, in a small SQLite
 * database (`$OFS_HOME/runtime.db`, every change in a `BEGIN IMMEDIATE` transaction):
 *
 * - **Run slots.** At most `limits.parallelRuns` tasks run at the same time on the machine, and
 *   at most a factory's share for one factory. A runner holds a slot only while it runs a task
 *   (a task waiting at a gate holds none). Each slot names its process and is kept alive by a
 *   heartbeat; a slot whose process is gone, or whose heartbeat stopped, is taken over. Who may
 *   take one, and which tasks go first, is in `slots.ts`.
 * - **The `ofs start` lock and heartbeat.** One long-running runner per `$OFS_HOME`.
 *   Other commands read its heartbeat to know whether one is alive. Its row also says what it
 *   holds back and why (`runner-holds.ts`), which ends with it.
 * - **The request to stop.** `ofs stop` writes it for the process that holds the lock, and that
 *   process looks for it: a signal would end a process at once on Windows.
 * - **A runner that hands over.** While another one takes over from it, it keeps a row beside the
 *   lock until its running steps have ended (`handover.ts`).
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { actorIn, type Actor } from "../exec/actor.js";
import { ofsHome } from "../exec/home.js";
import {
  besideRefusal,
  forgetGone,
  handedOver,
  type HandedTo,
  handOver,
  type LeavingRunner,
  leavingRunners,
  type RunnerBuild,
  RUNNERS_TABLE,
  writeBuild,
  writeStop,
} from "./handover.js";
import {
  lacksHolds,
  processRowSchema,
  slotRowsSchema,
} from "./machine-rows.js";
import {
  freeSlot,
  leaveQueue,
  takeSlot,
  waitsForSlot,
  QUEUE_TABLES,
  type SlotRequest,
} from "./slots.js";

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
  /** What it holds back, as it wrote it (`runner-holds.ts`). */
  holds?: string | undefined;
}

export interface Held {
  release(): void;
}

/** How a runner is asked to stop: after the steps that run now, or at once. */
export type StopHow = "after-steps" | "now";

/** The `ofs start` lock as its holder has it. */
export interface HeldRuntime extends Held {
  /** Writes what the runner holds back, for other processes to read (`runtimeProcess`). */
  tellHolds(holds: string): void;
  /** What `ofs stop` asked of this process so far. */
  stopAsked(): StopHow | undefined;
  /** Who asked it; undefined when nobody did, or the request does not say. */
  stopActor(): Actor | undefined;
  /** The runner that took over from this one; undefined while none did. */
  handedTo(): HandedTo | undefined;
  /** Says what this runner still does beside its tasks, once its loop has ended. */
  stillDoes(keys: readonly string[]): void;
}

/** What came of asking the runner to stop. */
type StopAsked =
  /** No process is recorded. */
  | { kind: "none" }
  /** One is recorded, but no process has its id any more. */
  | { kind: "gone"; pid: number }
  /** A process with its id runs, but its heartbeat stopped: it hangs, or the id is another's by now. */
  | { kind: "stalled"; pid: number }
  /** It runs a version that does not look for the request. */
  | { kind: "deaf"; pid: number }
  /**
   * The request is written; `steps` is how many steps the process ran then. `others` are the runners
   * that hand over to it, which were asked too; their steps are in `steps`.
   */
  | (RunnerId & { kind: "asked"; steps: number; others: RunnerId[] });

interface RunnerId {
  pid: number;
  owner: string;
}

/** Where a process that was asked to stop is. `silent`: it exists, but its heartbeat stopped. */
type StopProgress = "running" | "silent" | "dead" | "released";

/**
 * The `ofs start` lock: held, not taken because a live process (the holder) has it, or `refused`:
 * this build cannot run beside a runner that is alive.
 */
interface RuntimeLock {
  held?: HeldRuntime;
  holder?: RuntimeProcessInfo;
  refused?: string;
}

/** What a process asks for the lock with. */
interface LockAsk {
  /** Its build. Without one, no other runner can take over from it. */
  build?: RunnerBuild;
  /** Takes over from a live runner, as whoever asks for it. */
  takeOver?: { actor: Actor } | undefined;
}

/** The owner of the `start` row. */
const ownerRowSchema = z.object({ owner: z.coerce.string() });

/** What a runner was asked; it has a row from the moment it holds the lock. */
const stopRowSchema = z
  .object({ how: z.enum(["after-steps", "now"]).nullable() })
  .optional();

/** Who asked, as JSON in `stop_actors`: a table of its own, so an older `runtime.db` needs no change. */
const stopActorRowSchema = z.object({ actor: z.string() }).optional();

/** Busy or closed: what is not written now is written with the next change, or goes stale. */
function tried<T>(write: () => T): T | undefined {
  try {
    return write();
  } catch {
    return undefined;
  }
}

export class MachineState {
  readonly staleMs: number;
  readonly heartbeatMs: number;
  readonly now: () => number;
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
        started_at INTEGER NOT NULL, heartbeat_at INTEGER NOT NULL, holds TEXT);
      CREATE TABLE IF NOT EXISTS stop_requests (owner TEXT PRIMARY KEY, how TEXT);
      CREATE TABLE IF NOT EXISTS stop_actors (owner TEXT PRIMARY KEY, actor TEXT NOT NULL);
      ${QUEUE_TABLES}
      ${RUNNERS_TABLE}
    `);
    const machine = new MachineState(db, timing);
    if (lacksHolds(db))
      machine.tx(() => {
        // Again, now that no other process can add it in between.
        if (lacksHolds(db))
          db.exec("ALTER TABLE processes ADD COLUMN holds TEXT");
      });
    return machine;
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

  /**
   * Takes a slot if the task may have one (`slots.ts`). Stale slots are freed first. `asker` names
   * who will ask again when there is none (`SlotAsker`): the task then keeps its place.
   */
  tryAcquireSlot(
    request: SlotRequest,
    asker?: string,
  ): (Held & { owner: string }) | undefined {
    const owner = randomUUID();
    const taken = this.tx(() =>
      takeSlot(this.db, {
        request,
        owner,
        asker,
        now: this.now(),
        stale: (pid, heartbeatAt) => this.stale(pid, heartbeatAt),
      }),
    );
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
          this.tx(() => freeSlot(this.db, owner));
        } catch {
          // closed: the slot goes stale and is taken over
        }
      },
    };
  }

  /** The task of `request` no longer waits for a slot in the name of `asker`. */
  leaveSlotQueue(asker: string, request: SlotRequest): void {
    try {
      leaveQueue(this.db, asker, request);
    } catch {
      // busy or closed: nobody asks for it any more, so its row goes stale
    }
  }

  /** Whether a live process waits for a slot for the task. */
  waitsForSlot(factoryId: string, taskId: string): boolean {
    return waitsForSlot(this.db, { factoryId, taskId }, (pid, heartbeatAt) =>
      this.stale(pid, heartbeatAt),
    );
  }

  // -------------------------------------------------------------------------
  // The runner (`ofs start`)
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
      holds: r.holds ?? undefined,
    };
  }

  /** The live runners that hand over, the oldest first. */
  leaving(): LeavingRunner[] {
    return leavingRunners(this.db, (pid, beat) => this.stale(pid, beat));
  }

  /** The logs of the tasks say that this runner handed over. */
  handoverNoted(owner: string): void {
    this.db.prepare("UPDATE runners SET noted = 1 WHERE owner = ?").run(owner);
  }

  private startOwner(): string {
    return ownerRowSchema.parse(
      this.db.prepare("SELECT owner FROM processes WHERE name = 'start'").get(),
    ).owner;
  }

  /**
   * Takes the `ofs start` lock. A live process that holds it keeps it (`holder`), unless this one
   * takes over: then that process is asked to stop after its running steps. Refused, before anything
   * is written, when this build cannot run beside a runner that is alive.
   */
  acquireRuntimeLock({ build, takeOver }: LockAsk = {}): RuntimeLock {
    const owner = randomUUID();
    const none = this.tx((): RuntimeLock | undefined => {
      const current = this.runtimeProcess();
      const holder = current?.alive ? current : undefined;
      if (holder !== undefined && takeOver === undefined) return { holder };
      const from = holder && { pid: holder.pid, owner: this.startOwner() };
      const leaving = this.leaving();
      for (const one of [...leaving, ...(from ? [from] : [])]) {
        const refused = build && besideRefusal(this.db, one, build);
        if (refused !== undefined) return { refused };
      }
      if (from !== undefined) {
        const { version = "" } = build ?? {};
        writeStop(this.db, {
          owner: from.owner,
          how: "after-steps",
          actor: takeOver?.actor,
        });
        handOver(this.db, from, { pid: process.pid, version });
      }
      // What was asked of a process that is gone is dropped.
      forgetGone(this.db, this.leaving());
      const now = this.now();
      this.db
        .prepare(
          `INSERT INTO processes (name, owner, pid, started_at, heartbeat_at) VALUES ('start', ?, ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET owner = excluded.owner, pid = excluded.pid,
             started_at = excluded.started_at, heartbeat_at = excluded.heartbeat_at,
             holds = NULL`,
        )
        .run(owner, process.pid, now, now);
      // The row says that this process looks for a request.
      this.db
        .prepare("INSERT INTO stop_requests (owner, how) VALUES (?, NULL)")
        .run(owner);
      if (build !== undefined) writeBuild(this.db, owner, build);
      return undefined;
    });
    return none ?? { held: this.held(owner) };
  }

  /** The lock as this process holds it, also after another runner took over from it. */
  private held(owner: string): HeldRuntime {
    const timer = this.heartbeat(
      "UPDATE processes SET heartbeat_at = ? WHERE owner = ?",
      owner,
    );
    return {
      // Throws when the database is busy: the runner then writes it with its next look.
      tellHolds: (holds) => {
        this.db
          .prepare(
            "UPDATE processes SET holds = ? WHERE name = 'start' AND owner = ?",
          )
          .run(holds, owner);
      },
      stopAsked: () => this.stopAsked(owner),
      stopActor: () => this.stopActor(owner),
      handedTo: () => tried(() => handedOver(this.db, owner)),
      stillDoes: (keys) =>
        void tried(() =>
          this.db
            .prepare("UPDATE runners SET busy = ? WHERE owner = ?")
            .run(JSON.stringify(keys), owner),
        ),
      release: () => {
        clearInterval(timer);
        tried(() =>
          this.db.prepare("DELETE FROM processes WHERE owner = ?").run(owner),
        );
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
   * Asks the live runner to stop, and those that hand over to it. A request to stop at once is
   * never weakened (`writeStop`). When the runner is gone and one that handed over to it still ends
   * its steps, that one is the runner that was asked.
   */
  askToStop(how: StopHow, actor?: Actor): StopAsked {
    return this.tx((): StopAsked => {
      const asked: RunnerId[] = this.leaving();
      for (const { owner } of asked) writeStop(this.db, { owner, how, actor });
      const current = this.runtimeProcess();
      if (current !== undefined && pidAlive(current.pid)) {
        const { pid } = current;
        if (!current.alive) return { kind: "stalled", pid };
        const owner = this.startOwner();
        if (!writeStop(this.db, { owner, how, actor }))
          return { kind: "deaf", pid };
        asked.unshift({ pid, owner });
      }
      const [first, ...others] = asked.map(({ pid, owner }) => ({
        pid,
        owner,
      }));
      if (first === undefined)
        return current === undefined
          ? { kind: "none" }
          : { kind: "gone", pid: current.pid };
      const pids = new Set(asked.map(({ pid }) => pid));
      const steps = this.slots().filter((s) => pids.has(s.pid)).length;
      return { kind: "asked", ...first, steps, others };
    });
  }

  /** Where the process that holds or held the lock as `owner` is. */
  stopProgress(owner: string): StopProgress {
    const row = processRowSchema.parse(
      this.db.prepare("SELECT * FROM processes WHERE owner = ?").get(owner),
    );
    if (row === undefined) return "released";
    if (!pidAlive(row.pid)) return "dead";
    return this.stale(row.pid, row.heartbeat_at) ? "silent" : "running";
  }
}
