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
 */
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
    return (error as NodeJS.ErrnoException).code === "EPERM";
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
    const rows = this.db
      .prepare("SELECT * FROM slots ORDER BY acquired_at")
      .all() as Array<Record<string, unknown>>;
    return rows
      .map((r) => ({
        owner: String(r["owner"]),
        pid: Number(r["pid"]),
        factoryId: String(r["factory_id"]),
        taskId: String(r["task_id"]),
        acquiredAt: Number(r["acquired_at"]),
        heartbeatAt: Number(r["heartbeat_at"]),
      }))
      .filter((s) => !this.stale(s.pid, s.heartbeatAt));
  }

  /** Takes a slot if one is free (and the factory is under its share). Stale slots are freed first. */
  tryAcquireSlot(request: SlotRequest): (Held & { owner: string }) | undefined {
    const owner = randomUUID();
    const taken = this.tx(() => {
      for (const s of this.db
        .prepare("SELECT owner, pid, heartbeat_at FROM slots")
        .all() as Array<Record<string, unknown>>) {
        if (this.stale(Number(s["pid"]), Number(s["heartbeat_at"])))
          this.db
            .prepare("DELETE FROM slots WHERE owner = ?")
            .run(String(s["owner"]));
      }
      const total = Number(
        (
          this.db.prepare("SELECT COUNT(*) AS n FROM slots").get() as {
            n: number;
          }
        ).n,
      );
      if (total >= request.limit) return false;
      if (request.share !== undefined) {
        const mine = Number(
          (
            this.db
              .prepare("SELECT COUNT(*) AS n FROM slots WHERE factory_id = ?")
              .get(request.factoryId) as { n: number }
          ).n,
        );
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
    const r = this.db
      .prepare("SELECT * FROM processes WHERE name = 'start'")
      .get() as Record<string, unknown> | undefined;
    if (!r) return undefined;
    const pid = Number(r["pid"]);
    const heartbeatAt = Number(r["heartbeat_at"]);
    return {
      pid,
      startedAt: Number(r["started_at"]),
      heartbeatAt,
      alive: !this.stale(pid, heartbeatAt),
    };
  }

  /** Takes the `ofs start` lock, or returns undefined (with the holder) when a live process holds it. */
  acquireRuntimeLock(): { held?: Held; holder?: RuntimeProcessInfo } {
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
      return undefined;
    });
    if (holder) return { holder };
    const timer = this.heartbeat(
      "UPDATE processes SET heartbeat_at = ? WHERE owner = ? AND name = 'start'",
      owner,
    );
    return {
      held: {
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
      ? (
          db.prepare("SELECT * FROM slots ORDER BY acquired_at").all() as Array<
            Record<string, unknown>
          >
        )
          .map((r) => ({
            owner: String(r["owner"]),
            pid: Number(r["pid"]),
            factoryId: String(r["factory_id"]),
            taskId: String(r["task_id"]),
            acquiredAt: Number(r["acquired_at"]),
            heartbeatAt: Number(r["heartbeat_at"]),
          }))
          .filter((s) => !stale(s.pid, s.heartbeatAt))
      : [];
    const out: MachineStatus = { present: true, slots };
    const r = has("processes")
      ? (db.prepare("SELECT * FROM processes WHERE name = 'start'").get() as
          | Record<string, unknown>
          | undefined)
      : undefined;
    if (r) {
      const pid = Number(r["pid"]);
      const heartbeatAt = Number(r["heartbeat_at"]);
      out.runtimeProcess = {
        pid,
        startedAt: Number(r["started_at"]),
        heartbeatAt,
        alive: !stale(pid, heartbeatAt),
      };
    }
    return out;
  } finally {
    db.close();
  }
}
