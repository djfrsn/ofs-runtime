/**
 * The machine's queues of heavy commands, in the same small SQLite database as the run slots
 * (`$OFS_HOME/runtime.db`, every change in a `BEGIN IMMEDIATE` transaction). One table,
 * `command_slots`, holds every command that waits for a slot and every one that has it, so the
 * runtime, a detached `ofs run`, an agent's `ofs check-slot` and a person's share one queue
 * without a daemon: each process asks the table and polls while it waits.
 *
 * First come first served: a row takes the next ticket when it joins, and a command only takes a
 * slot when its queue has one free and no row of that queue with a smaller ticket is still
 * waiting. A row whose process is gone, or whose heartbeat stopped, is removed before every
 * decision, so a crash, a kill, or a `release` that never ran never keeps a slot.
 *
 * See docs/execution.md and docs/config.md (`limits.queues`).
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { ofsHome } from "../exec/home.js";
import {
  LONG_HOLD_MS,
  queueLimit,
  type CommandQueue,
  type HeldSlot,
  type LongHold,
  type QueueLimits,
  type QueueWait,
  type SlotAsk,
} from "../exec/queue-types.js";
import { readConfig } from "../registry/config.js";
import { pidAlive } from "./machine.js";
import { sleep } from "./sleep.js";

/** Default milliseconds between two looks at the queue while a command waits. */
const DEFAULT_POLL_MS = 250;

/** A row of `command_slots` whose holder may be gone. */
const livenessRowsSchema = z.array(
  z.object({
    owner: z.coerce.string(),
    pid: z.coerce.number(),
    heartbeat_at: z.coerce.number(),
  }),
);

const countRowSchema = z.object({ n: z.coerce.number() });
const ticketRowSchema = z.object({ ticket: z.coerce.number() });

/** A command that holds a slot, or waits for one, as `ofs doctor` reads it. */
export interface SlotRow {
  owner: string;
  queue: string;
  ticket: number;
  pid: number;
  state: "waiting" | "running";
  label: string;
  factoryId: string;
  taskId: string;
  enqueuedAt: number;
  /** When it took the slot; null while it waits. */
  startedAt: number | null;
  heartbeatAt: number;
}

const slotRowsSchema = z.array(
  z
    .object({
      owner: z.coerce.string(),
      queue: z.coerce.string(),
      ticket: z.coerce.number(),
      pid: z.coerce.number(),
      state: z.enum(["waiting", "running"]),
      label: z.coerce.string(),
      factory_id: z.coerce.string(),
      task_id: z.coerce.string(),
      enqueued_at: z.coerce.number(),
      started_at: z.coerce.number().nullable(),
      heartbeat_at: z.coerce.number(),
    })
    .transform(
      (r): SlotRow => ({
        owner: r.owner,
        queue: r.queue,
        ticket: r.ticket,
        pid: r.pid,
        state: r.state,
        label: r.label,
        factoryId: r.factory_id,
        taskId: r.task_id,
        enqueuedAt: r.enqueued_at,
        startedAt: r.started_at,
        heartbeatAt: r.heartbeat_at,
      }),
    ),
);

export interface SlotQueueOptions {
  /** Environment that decides `$OFS_HOME`. Default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /**
   * The limit of each queue. Read again before every decision, so a change of `limits.queues`
   * takes effect while commands run. Default: the machine config's.
   */
  limits?: () => QueueLimits;
  /** A row whose heartbeat is older than this is gone. Default 60 s. */
  staleMs?: number;
  /** How often a waiting command looks again. Default 250 ms. */
  pollMs?: number;
  now?: () => number;
}

/** What one attempt at a slot found. */
interface Attempt {
  taken: boolean;
  limit: number;
  ahead: number;
  longHold: LongHold | undefined;
}

export class SlotQueue implements CommandQueue {
  readonly staleMs: number;
  readonly pollMs: number;
  private readonly db: DatabaseSync;
  private readonly now: () => number;
  private readonly heartbeatMs: number;
  private readonly readLimits: () => QueueLimits;
  /** The last limits that could be read: an unreadable config does not stop a command. */
  private limits: QueueLimits = {};

  private constructor(db: DatabaseSync, options: SlotQueueOptions) {
    this.db = db;
    this.staleMs = options.staleMs ?? 60_000;
    this.pollMs = options.pollMs ?? DEFAULT_POLL_MS;
    this.heartbeatMs = Math.max(10, Math.floor(this.staleMs / 4));
    this.now = options.now ?? Date.now;
    const env = options.env ?? process.env;
    this.readLimits = options.limits ?? (() => readConfig(env).limits.queues);
  }

  static open(options: SlotQueueOptions = {}): SlotQueue {
    const home = ofsHome(options.env ?? process.env);
    mkdirSync(home, { recursive: true });
    const db = new DatabaseSync(join(home, "runtime.db"), { timeout: 5000 });
    db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS command_slots (
        owner TEXT PRIMARY KEY, queue TEXT NOT NULL, ticket INTEGER NOT NULL, pid INTEGER NOT NULL,
        state TEXT NOT NULL, label TEXT NOT NULL, factory_id TEXT NOT NULL, task_id TEXT NOT NULL,
        enqueued_at INTEGER NOT NULL, started_at INTEGER, heartbeat_at INTEGER NOT NULL);
    `);
    return new SlotQueue(db, options);
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }

  /** Every command that holds a slot or waits for one, oldest ticket first (gone ones left out). */
  rows(): SlotRow[] {
    const rows = slotRowsSchema.parse(
      this.db.prepare("SELECT * FROM command_slots ORDER BY ticket").all(),
    );
    return rows.filter((r) => !this.gone(r.pid, r.heartbeatAt));
  }

  /** How many commands of `queue` may run at a time on this machine, as the config has it now. */
  limitOf(queue: string): number {
    return queueLimit(this.currentLimits(), queue);
  }

  /**
   * Waits for a slot of `ask.queue`, first come first served. Anything thrown on the way — an
   * `onWaiting` that failed, a database that went away — takes this command out of the queue
   * first, so a row never waits for a caller that is no longer waiting.
   */
  async take(ask: SlotAsk): Promise<HeldSlot> {
    const owner = randomUUID();
    const began = this.now();
    let told = false;
    try {
      for (;;) {
        const attempt = this.attempt(owner, ask);
        if (attempt.taken)
          return this.held(owner, ask.queue, this.now() - began);
        if (!told) {
          told = true;
          ask.onWaiting?.(wait(ask.queue, attempt));
        }
        await sleep(this.pollMs).done;
      }
    } catch (error) {
      try {
        this.drop(owner);
      } catch {
        // closed: the row goes stale and the next reap removes it
      }
      throw error;
    }
  }

  /** The slot this process now holds, with the heartbeat that keeps it and the release that frees it. */
  private held(owner: string, queue: string, waitedMs: number): HeldSlot {
    const timer = setInterval(() => {
      try {
        this.beat(owner);
      } catch {
        // busy or closed: the next beat tries again
      }
    }, this.heartbeatMs);
    timer.unref();
    let freed = false;
    return {
      queue,
      waitedMs,
      release: () => {
        if (freed) return;
        freed = true;
        clearInterval(timer);
        try {
          this.drop(owner);
        } catch {
          // closed: the row goes stale and the next reap removes it
        }
      },
    };
  }

  /**
   * One look at the queue, in a transaction: gone rows are removed, this command joins if it has
   * not yet, and it takes a slot when its queue has one free and nothing is ahead of it.
   */
  private attempt(owner: string, ask: SlotAsk): Attempt {
    return this.tx(() => {
      this.reap();
      const now = this.now();
      const ticket = this.join(owner, ask, now);
      const limit = this.limitOf(ask.queue);
      const running = this.count(
        "SELECT COUNT(*) AS n FROM command_slots WHERE queue = ? AND state = 'running'",
        ask.queue,
      );
      const ahead = this.count(
        "SELECT COUNT(*) AS n FROM command_slots WHERE queue = ? AND state = 'waiting' AND ticket < ?",
        ask.queue,
        ticket,
      );
      const taken = running < limit && ahead === 0;
      if (taken) {
        this.db
          .prepare(
            "UPDATE command_slots SET state = 'running', started_at = ?, heartbeat_at = ? WHERE owner = ?",
          )
          .run(now, now, owner);
      }
      return { taken, limit, ahead, longHold: this.longHold(ask.queue, now) };
    });
  }

  /** This command's ticket: the row it already has, or a new row at the back of the queue. */
  private join(owner: string, ask: SlotAsk, now: number): number {
    const mine = this.db
      .prepare("SELECT ticket FROM command_slots WHERE owner = ?")
      .get(owner);
    if (mine !== undefined) {
      this.beat(owner);
      return ticketRowSchema.parse(mine).ticket;
    }
    const ticket =
      this.count("SELECT COALESCE(MAX(ticket), 0) AS n FROM command_slots") + 1;
    this.db
      .prepare(
        `INSERT INTO command_slots
           (owner, queue, ticket, pid, state, label, factory_id, task_id, enqueued_at, started_at, heartbeat_at)
         VALUES (?, ?, ?, ?, 'waiting', ?, ?, ?, ?, NULL, ?)`,
      )
      .run(
        owner,
        ask.queue,
        ticket,
        process.pid,
        ask.label,
        ask.factoryId ?? "",
        ask.taskId ?? "",
        now,
        now,
      );
    return ticket;
  }

  /** A slot of `queue` held past the generous limit, for the report; it is never taken away. */
  private longHold(queue: string, now: number): LongHold | undefined {
    const rows = slotRowsSchema.parse(
      this.db
        .prepare(
          "SELECT * FROM command_slots WHERE queue = ? AND state = 'running' ORDER BY started_at",
        )
        .all(queue),
    );
    for (const row of rows) {
      const heldMs = row.startedAt === null ? 0 : now - row.startedAt;
      if (heldMs >= LONG_HOLD_MS) return { label: row.label, heldMs };
    }
    return undefined;
  }

  /** Removes every row whose process is gone or whose heartbeat stopped. */
  private reap(): void {
    const rows = livenessRowsSchema.parse(
      this.db
        .prepare("SELECT owner, pid, heartbeat_at FROM command_slots")
        .all(),
    );
    for (const row of rows) {
      if (this.gone(row.pid, row.heartbeat_at)) this.drop(row.owner);
    }
  }

  private gone(pid: number, heartbeatAt: number): boolean {
    return !pidAlive(pid) || heartbeatAt < this.now() - this.staleMs;
  }

  private beat(owner: string): void {
    this.db
      .prepare("UPDATE command_slots SET heartbeat_at = ? WHERE owner = ?")
      .run(this.now(), owner);
  }

  private drop(owner: string): void {
    this.db.prepare("DELETE FROM command_slots WHERE owner = ?").run(owner);
  }

  private count(sql: string, ...args: Array<string | number>): number {
    return countRowSchema.parse(this.db.prepare(sql).get(...args)).n;
  }

  /** The limits as the config has them now; an unreadable config keeps the last ones read. */
  private currentLimits(): QueueLimits {
    try {
      this.limits = this.readLimits();
    } catch {
      // An invalid config is reported by every other command; a running check is not stopped by it.
    }
    return this.limits;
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
}

/** What the caller is told when its command has to wait. */
function wait(queue: string, attempt: Attempt): QueueWait {
  const out: QueueWait = {
    queue,
    limit: attempt.limit,
    ahead: attempt.ahead,
  };
  if (attempt.longHold !== undefined) out.longHold = attempt.longHold;
  return out;
}

/** Opens this machine's queue of heavy commands. Close it when done. */
export function openSlotQueue(options: SlotQueueOptions = {}): SlotQueue {
  return SlotQueue.open(options);
}
