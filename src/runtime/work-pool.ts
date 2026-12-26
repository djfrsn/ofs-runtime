/**
 * The machine's work pool (docs/design/work-pool.md): a number of work units that heavy commands
 * of every factory, runner and shell on one `$OFS_HOME` share. A command waits until its units
 * are free, holds them while it runs, and leaves a measured run behind.
 *
 * It lives in `runtime.db` beside the run slots and by their rule (`machine.ts`): every change in
 * a `BEGIN IMMEDIATE` transaction, every row with its process and a heartbeat, a row whose
 * process is gone removed by whoever looks next. There is no process that owns it: a waiter
 * looks for itself every `pollMs`.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ofsHome } from "../exec/home.js";
import type {
  WorkAsk,
  WorkCost,
  WorkHeld,
  WorkHolder,
  WorkWait,
} from "../exec/work.js";
import { HEARTBEAT, pidAlive } from "./presence.js";
import { WORK_TABLES } from "./runtime-tables.js";
import { urgentTasks } from "./slots.js";
import { chargedWeight, lookAt, reap, type PoolRule } from "./work-core.js";
import {
  allEntries,
  noteWentBefore,
  deleteEntry,
  insertRun,
  insertWait,
  pruneRuns,
  readTurns,
  rowsToLookAt,
  runsAfter,
  runsOfKey,
  writeState,
  type EntryRow,
  type RunRow,
} from "./work-db.js";
import { turnTaken, unitsOf } from "./work-rule.js";
import { inForce, keepSettings, type WorkSettings } from "./work-settings.js";

export interface WorkTiming {
  /** A row whose heartbeat is older than this is stale. Default 60 s. */
  staleMs?: number;
  /** How often a waiter looks. Default 250 ms. */
  pollMs?: number;
  /** How long a waiter may be passed by later ones that fit. Default 60 s. */
  passMs?: number;
  now?: () => number;
}

/** How long a waiter may be passed by later ones, unless a test says otherwise. */
export const PASS_MS = 60_000;

/** How long a write waits for another process's. */
const BUSY_MS = 5000;

/** How many holders a waiter is told about. */
const BEHIND = 5;

/** The holders a waiter is behind: the largest first, at most five. */
function holdersOf(rows: readonly EntryRow[]): WorkHolder[] {
  return rows
    .filter((r) => r.granted !== undefined)
    .toSorted((a, b) => (b.granted ?? 0) - (a.granted ?? 0))
    .slice(0, BEHIND)
    .map((r) => {
      const holder: WorkHolder = { label: r.label, units: r.granted ?? 0 };
      if (r.taskId !== undefined) holder.taskId = r.taskId;
      return holder;
    });
}

/** What `enter` is told besides the ask. */
export interface EnterOptions {
  signal?: AbortSignal | undefined;
  /** Called once, when the command has to wait: what holds the pool, and its size and use. */
  onWait?: (behind: WorkHolder[], size: number, used: number) => void;
}

/**
 * Sets the journal mode and makes the tables. Two processes that open a new home at the same
 * moment both try to set its journal mode, and there SQLite reports "locked" at once instead of
 * waiting as it does for a write: the one that lost tries again, for as long as a write waits.
 */
function prepare(db: DatabaseSync): void {
  const until = Date.now() + BUSY_MS;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    try {
      db.exec(`PRAGMA journal_mode = WAL; ${WORK_TABLES}`);
      return;
    } catch (error) {
      const locked =
        error instanceof Error && /locked|busy/i.test(error.message);
      if (!locked || Date.now() >= until) throw error;
      Atomics.wait(pause, 0, 0, 20);
    }
  }
}

export class WorkPool {
  private readonly staleMs: number;
  private readonly pollMs: number;
  private readonly passMs: number;
  private readonly now: () => number;

  private readonly db: DatabaseSync;

  private constructor(db: DatabaseSync, timing: WorkTiming) {
    this.db = db;
    this.staleMs = timing.staleMs ?? HEARTBEAT.staleMs;
    this.pollMs = timing.pollMs ?? 250;
    this.passMs = timing.passMs ?? PASS_MS;
    this.now = timing.now ?? Date.now;
  }

  /**
   * Opens the pool of this home. With `settings` (a command that read the machine's config),
   * they are kept for the processes that do not read it: `ofs exec` starts without the config.
   */
  static open(
    env: NodeJS.ProcessEnv = process.env,
    options: { settings?: WorkSettings; timing?: WorkTiming } = {},
  ): WorkPool {
    const home = ofsHome(env);
    mkdirSync(home, { recursive: true });
    const db = new DatabaseSync(join(home, "runtime.db"), {
      timeout: BUSY_MS,
    });
    prepare(db);
    const pool = new WorkPool(db, options.timing ?? {});
    const { settings } = options;
    if (settings !== undefined) pool.tx(() => keepSettings(db, settings));
    return pool;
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

  /**
   * The live rows; those of a process that is gone or silent are removed. The row of the one
   * that looks (`self`) is never stale to itself: a machine that slept wakes with every
   * heartbeat old. Inside a transaction.
   */
  private live(self?: string): EntryRow[] {
    const { live, gone } = reap(allEntries(this.db), self, this.clock());
    for (const row of gone) this.dropGone(row.id);
    return live;
  }

  /**
   * Removes the row of a process that is gone. One of an `ofs exec` that was killed while it
   * waited can keep no wait itself: it is kept here, up to its last look.
   */
  private dropGone(id: string): void {
    const row = allEntries(this.db).find((one) => one.id === id);
    deleteEntry(this.db, id);
    if (row?.kind !== "exec" || row.taskId === undefined || row.granted) return;
    insertWait(this.db, row.taskId, {
      kind: "exec",
      label: row.label,
      units: 0,
      size: inForce(this.db).size,
      startedAt: row.enqueuedAt,
      waitedMs: row.heartbeatAt - row.enqueuedAt,
      behind: [],
    });
  }

  private clock(): Pick<PoolRule, "now" | "staleMs" | "alive"> {
    return { now: this.now(), staleMs: this.staleMs, alive: pidAlive };
  }

  async enter(
    ask: WorkAsk,
    options: EnterOptions | AbortSignal = {},
  ): Promise<WorkHeld> {
    const { signal, onWait } =
      options instanceof AbortSignal
        ? { signal: options, onWait: undefined }
        : options;
    const id = randomUUID();
    const enqueuedAt = this.tx(() => this.enqueue(id, ask));
    let behind: WorkHolder[] = [];
    let size = 0;
    const waited = (units: number, until: number): void =>
      this.keepWait(ask, {
        kind: ask.kind,
        label: ask.label,
        units,
        size,
        startedAt: enqueuedAt,
        waitedMs: until - enqueuedAt,
        behind,
      });
    for (;;) {
      const look = this.tx(() => {
        const found = this.look(id, ask);
        size = found.size;
        // A check and a command stage's command report their own wait (`runPooled`).
        if ("units" in found && ask.kind === "exec")
          waited(found.units, found.at);
        return found;
      });
      if ("units" in look) {
        const waitedMs = behind.length === 0 ? 0 : look.at - enqueuedAt;
        return this.hold({ id, ask, enqueuedAt, waitedMs, behind }, look);
      }
      if (behind.length === 0) {
        behind = look.behind;
        onWait?.(behind, look.size, look.used);
      }
      try {
        await sleep(this.pollMs, signal);
      } catch (error) {
        this.leave(id);
        try {
          this.tx(() => waited(0, this.now()));
        } catch {
          // closed or busy: the wait then reads as the time of what it was in
        }
        throw error;
      }
    }
  }

  /** Keeps a wait nobody else reports for the task it was in. Inside a transaction. */
  private keepWait(ask: WorkAsk, wait: WorkWait): void {
    if (ask.taskId !== undefined && wait.behind.length > 0)
      insertWait(this.db, ask.taskId, wait);
  }

  private enqueue(id: string, ask: WorkAsk): number {
    const now = this.now();
    const weight = chargedWeight(
      ask.weight,
      runsOfKey(this.db, ask.key),
      inForce(this.db).settings.weights,
    );
    this.db
      .prepare(
        `INSERT INTO work_entries (id, pid, party, kind, label, key, factory_id, task_id, weight,
           enqueued_at, heartbeat_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        process.pid,
        ask.taskId ?? `pid ${process.pid}`,
        ask.kind,
        ask.label,
        ask.key,
        ask.factoryId ?? null,
        ask.taskId ?? null,
        weight === "all" ? null : weight,
        now,
        now,
      );
    return now;
  }

  /** One look of a waiter: its units when it may go, else what it is behind. */
  private look(
    id: string,
    ask: WorkAsk,
  ):
    | { units: number; size: number; others: number; at: number }
    | { behind: WorkHolder[]; size: number; used: number } {
    const { size } = inForce(this.db);
    const turns = readTurns(this.db);
    const clock = this.clock();
    const urgent = urgentTasks(
      this.db,
      (pid, beat) => !pidAlive(pid) || beat < clock.now - clock.staleMs,
    );
    const rule = {
      ...clock,
      size,
      passMs: this.passMs,
      turns,
      urgent,
    };
    const { now } = rule;
    let found = lookAt(rowsToLookAt(this.db, rule), id, rule);
    for (const gone of found.gone) this.dropGone(gone);
    if (found.missing) {
      // Another process took this row for stale while this one could not look: it waits anew.
      this.enqueue(id, ask);
      found = lookAt(rowsToLookAt(this.db, rule), id, rule);
    }
    const { units, used } = found;
    if (units === undefined) {
      this.db
        .prepare("UPDATE work_entries SET heartbeat_at = ? WHERE id = ?")
        .run(now, id);
      const behind = holdersOf(allEntries(this.db));
      // Nothing holds units and it still waits: it is behind a waiter that goes first.
      return {
        behind:
          behind.length > 0
            ? behind
            : [{ label: "a command that goes first", units: 0 }],
        size,
        used,
      };
    }
    this.db
      .prepare(
        "UPDATE work_entries SET granted = ?, size = ?, others = ?, granted_at = ?, heartbeat_at = ? WHERE id = ?",
      )
      .run(units, size, used, now, now, id);
    if (found.passed !== undefined) noteWentBefore(this.db, id, found.passed);
    // A command of no task is its own asker and does not ask again: nothing to remember.
    if (ask.taskId !== undefined)
      writeState(this.db, "turns", turnTaken(turns, ask.taskId));
    return { units, size, others: used, at: now };
  }

  private hold(
    entry: {
      id: string;
      ask: WorkAsk;
      enqueuedAt: number;
      waitedMs: number;
      behind: WorkHolder[];
    },
    got: { units: number; size: number; others: number; at: number },
  ): WorkHeld {
    const { id, ask } = entry;
    const beat = setInterval(
      () => {
        try {
          this.db
            .prepare("UPDATE work_entries SET heartbeat_at = ? WHERE id = ?")
            .run(this.now(), id);
        } catch {
          // busy or closed: the next beat tries again
        }
      },
      Math.max(10, Math.floor(this.staleMs / HEARTBEAT.beats)),
    );
    beat.unref();
    let done = false;
    return {
      units: got.units,
      size: got.size,
      waitedMs: entry.waitedMs,
      behind: entry.behind,
      done: (cost?: WorkCost) => {
        if (done) return;
        done = true;
        clearInterval(beat);
        try {
          this.tx(() => {
            const ended = this.now();
            const others = usedBeside(
              { id, from: got.at, to: ended },
              this.live(id),
              runsAfter(this.db),
            );
            deleteEntry(this.db, id);
            if (cost === undefined) return;
            const run: Omit<RunRow, "id"> = {
              key: ask.key,
              kind: ask.kind,
              label: ask.label,
              factoryId: ask.factoryId,
              taskId: ask.taskId,
              units: got.units,
              size: got.size,
              others,
              enqueuedAt: entry.enqueuedAt,
              grantedAt: got.at,
              endedAt: ended,
              wallMs: cost.wallMs,
              cpuMs: cost.cpuMs,
              exitCode: cost.exitCode ?? undefined,
            };
            insertRun(this.db, run);
            pruneRuns(this.db, ask.key, this.now());
          });
        } catch {
          // The measurement could not be kept: the units are given back without it. If that
          // fails too (closed, busy for too long) the row goes stale and the next look removes it.
          this.leave(id);
        }
      },
    };
  }

  /** A waiter gives up its place. */
  private leave(id: string): void {
    try {
      deleteEntry(this.db, id);
    } catch {
      // closed: the row goes stale
    }
  }
}

/** Resolves after `ms`; rejects with the signal's reason when it is aborted first. */
function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortReason(signal));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function abortReason(signal: AbortSignal | undefined): Error {
  const reason: unknown = signal?.reason;
  return reason instanceof Error ? reason : new Error("aborted");
}

/** The units a waiting row will take of a pool of `size`. */
export function unitsWanted(row: EntryRow, size: number): number {
  return unitsOf(row.weight, size);
}

/**
 * The mean units other commands held while one command ran from `from` to `to`: those that still
 * hold theirs, and those that ended meanwhile and left a run.
 */
function usedBeside(
  me: { id: string; from: number; to: number },
  rows: readonly EntryRow[],
  runs: readonly RunRow[],
): number {
  const span = me.to - me.from;
  const during = (from: number, to: number): number =>
    span <= 0
      ? Number(from <= me.from && to >= me.to)
      : Math.max(0, Math.min(to, me.to) - Math.max(from, me.from)) / span;
  let units = 0;
  for (const row of rows)
    if (row.id !== me.id && row.granted !== undefined)
      units += row.granted * during(row.grantedAt ?? me.to, me.to);
  for (const run of runs)
    if (run.endedAt >= me.from)
      units += run.units * during(run.grantedAt, run.endedAt);
  return units;
}
