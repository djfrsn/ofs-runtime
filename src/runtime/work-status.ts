/**
 * The work pool as a person or a page reads it (`ofs pool`, `GET /api/pool`, a task's `waiting`
 * field): read-only, like `readMachineStatus`. No folder, table or row is made or changed, so
 * stale rows are left out here and removed by the next process that waits.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ofsHome } from "../exec/home.js";
import { waitingText } from "../exec/retry.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { HEARTBEAT, pidAlive } from "./presence.js";
import { urgentTasks } from "./slots.js";
import { turnsBehind } from "./work-core.js";
import {
  allEntries,
  hasWorkTables,
  readTurns,
  readWentBefore,
  runsAfter,
  type RunRow,
} from "./work-db.js";
import { learnedWidth } from "./work-history.js";
import { PASS_MS, unitsWanted } from "./work-pool.js";
import {
  defaultWorkSettings,
  inForce,
  type WorkSettings,
} from "./work-settings.js";

/** A command in the pool. */
export interface PoolCommand {
  kind: string;
  label: string;
  taskId?: string;
  factoryId?: string;
  /** The units it holds, or will take. */
  units: number;
  pid: number;
  /** How long it has held its units, or waited for them. */
  forMs: number;
  /**
   * Of a waiter that waits for its turn: the task whose command asked later and goes first, or
   * `a command of no task`. Absent when it waits only for units.
   */
  turnAfter?: string;
  /**
   * Of a holder that was let through before a command past the pass limit: that command, how long
   * the holder's earlier runs took at most, and in how long the other was expected to have its
   * units. Absent in every other row.
   */
  wentBefore?: {
    label: string;
    taskId?: string;
    longestMs: number;
    startsInMs: number;
  };
}

/** What one command measured over its kept runs. */
export interface PoolKey {
  key: string;
  kind: string;
  factoryId?: string;
  runs: number;
  /** ISO time of the newest run. */
  lastAt: string;
  /** Median wall time. */
  wallMs: number;
  /** Median processor time of the process tree; absent when none was measured. */
  cpuMs?: number;
  /** The units it is charged once its runs are trusted; absent until then. */
  width?: number;
  /** Median wait for units. */
  waitedMs: number;
  /** The exit code of the newest run; absent when it had none. */
  lastExitCode?: number;
}

export interface PoolStatus {
  /** False when nothing has used the pool on this home yet. */
  present: boolean;
  size: number;
  settings: WorkSettings;
  /** Why the size is what it is, in one sentence. */
  reason: string;
  /**
   * False on Windows: no processor time of a command is measured there, so no weight is
   * learned and every command is charged what was declared, whatever `settings.weights` says.
   */
  cpuMeasured: boolean;
  inUse: number;
  holders: PoolCommand[];
  waiters: PoolCommand[];
  /** The measured commands, newest first; only when asked for. */
  history?: PoolKey[];
}

const median = (values: number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] ?? 0;
};

function keyOf(runs: RunRow[]): PoolKey | undefined {
  const newest = runs.at(-1);
  if (newest === undefined) return undefined;
  const out: PoolKey = {
    key: newest.key,
    kind: newest.kind,
    runs: runs.length,
    lastAt: new Date(newest.endedAt).toISOString(),
    wallMs: median(runs.map((r) => r.wallMs)),
    waitedMs: median(runs.map((r) => r.grantedAt - r.enqueuedAt)),
  };
  if (newest.factoryId !== undefined) out.factoryId = newest.factoryId;
  const cpu = runs.flatMap((r) => (r.cpuMs === undefined ? [] : [r.cpuMs]));
  if (cpu.length > 0) out.cpuMs = median(cpu);
  const width = learnedWidth(runs.toReversed());
  if (width !== undefined) out.width = width;
  if (newest.exitCode !== undefined) out.lastExitCode = newest.exitCode;
  return out;
}

function history(runs: RunRow[]): PoolKey[] {
  const byKey = new Map<string, RunRow[]>();
  for (const run of runs)
    byKey.set(run.key, [...(byKey.get(run.key) ?? []), run]);
  return [...byKey.values()]
    .flatMap((group) => keyOf(group) ?? [])
    .toSorted((a, b) => b.lastAt.localeCompare(a.lastAt));
}

function fixedReason(settings: WorkSettings): string {
  return `size ${settings.units}: fixed (limits.work.units, or one unit a core)`;
}

/** The pool of this home. `history`: with the measured commands. */
export function readWorkPool(
  env: NodeJS.ProcessEnv = process.env,
  options: {
    history?: boolean;
    staleMs?: number;
    now?: number;
    /** The machine's platform, for a test. */
    platform?: NodeJS.Platform;
  } = {},
): PoolStatus {
  const settings = defaultWorkSettings();
  const cpuMeasured = (options.platform ?? process.platform) !== "win32";
  const empty: PoolStatus = {
    present: false,
    size: settings.units,
    settings,
    reason: fixedReason(settings),
    cpuMeasured,
    inUse: 0,
    holders: [],
    waiters: [],
  };
  const file = join(ofsHome(env), "runtime.db");
  if (!existsSync(file)) return empty;
  const db = new DatabaseSync(file, { readOnly: true, timeout: 2000 });
  try {
    if (!hasWorkTables(db)) return empty;
    const now = options.now ?? Date.now();
    const staleMs = options.staleMs ?? HEARTBEAT.staleMs;
    const force = inForce(db);
    const stale = (pid: number, heartbeatAt: number) =>
      !pidAlive(pid) || heartbeatAt < now - staleMs;
    const rows = allEntries(db).filter((r) => !stale(r.pid, r.heartbeatAt));
    const behind = turnsBehind(rows, {
      size: force.size,
      now,
      passMs: PASS_MS,
      turns: readTurns(db),
      urgent: urgentTasks(db, stale),
    });
    const passes = readWentBefore(db);
    const command = (r: (typeof rows)[number]): PoolCommand => {
      const out: PoolCommand = {
        kind: r.kind,
        label: r.label,
        units: r.granted ?? unitsWanted(r, force.size),
        pid: r.pid,
        forMs: Math.max(0, now - (r.grantedAt ?? r.enqueuedAt)),
      };
      if (r.taskId !== undefined) out.taskId = r.taskId;
      if (r.factoryId !== undefined) out.factoryId = r.factoryId;
      const first = behind.get(r.id);
      if (first !== undefined)
        out.turnAfter = first.taskId ?? "a command of no task";
      const passed = passes[r.id];
      if (passed !== undefined) {
        const { taskId, ...why } = passed;
        out.wentBefore = taskId === undefined ? why : { ...why, taskId };
      }
      return out;
    };
    const holders = rows.filter((r) => r.granted !== undefined).map(command);
    const status: PoolStatus = {
      present: true,
      size: force.size,
      settings: force.settings,
      cpuMeasured,
      reason: fixedReason(force.settings),
      inUse: holders.reduce((sum, h) => sum + h.units, 0),
      holders,
      waiters: rows.filter((r) => r.granted === undefined).map(command),
    };
    if (options.history === true) status.history = history(runsAfter(db));
    return status;
  } finally {
    db.close();
  }
}

/** The pool as it is now; undefined when it cannot be read this time, because it is busy. */
export function poolNow(home: string): PoolStatus | undefined {
  try {
    return readWorkPool({ OFS_HOME: home });
  } catch {
    return undefined;
  }
}

/**
 * What each task that waits for the pool says in its `waiting` field, by task id:
 * `for 10 work units to run check checkpoint (30 of 30 in use)`. Empty when none waits, and
 * when the pool cannot be read this time.
 */
export function poolWaits(
  home: string,
  status = poolNow(home),
): Map<string, string> {
  const waits = new Map<string, string>();
  if (status === undefined) return waits; // the field is left out this time
  for (const waiter of status.waiters) {
    if (waiter.taskId === undefined || waits.has(waiter.taskId)) continue;
    const units = `${waiter.units} work unit${waiter.units === 1 ? "" : "s"}`;
    waits.set(
      waiter.taskId,
      `for ${units} to run ${waiter.label} (${status.inUse} of ${status.size} in use)`,
    );
  }
  return waits;
}

/**
 * What a task waits for, in words, for its `waiting` field: the usage limit of its agent, or what
 * the command that is run again later said (`waitingText`), and a task whose check or command
 * waits for the machine's work pool says for how many units. `pool`: the pool, which a list reads
 * once for all of its tasks.
 */
export function taskWaiting(
  store: Store,
  task: TaskRecord,
  pool: () => PoolStatus | undefined = () => poolNow(store.paths.home),
): string | undefined {
  if (task.status === "running")
    return poolWaits(store.paths.home, pool()).get(task.id);
  return waitingText(store, task);
}
