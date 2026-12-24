/**
 * The answer of `GET /api/pool` (`pool.ts`): the machine's work pool as `ofs pool --json` prints
 * it (docs/work-pool.md), less what a page may not hold. A word of a command that names a path
 * is sent as `<path>`, so the answer names no folder of this machine, and no process id is sent.
 */

/** A command that holds units of the pool, or waits for them. */
export interface PoolCommandView {
  /** `check`, `command` (a command stage) or `exec` (`ofs exec`). */
  kind: string;
  /** `check <name>`, `stage <name>`, or the words of an `ofs exec` command. */
  label: string;
  taskId?: string;
  factoryId?: string;
  /** The units it holds, or will take. */
  units: number;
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

/** What the pool measured of one command over the runs it keeps. */
export interface PoolKeyView {
  key: string;
  kind: string;
  factoryId?: string;
  runs: number;
  /** ISO time of the newest run. */
  lastAt: string;
  /** Medians over the kept runs. `cpuMs` is of the whole process tree; absent when unmeasured. */
  wallMs: number;
  cpuMs?: number;
  waitedMs: number;
  /** The units the command is charged once its runs are trusted; absent until then. */
  width?: number;
  lastExitCode?: number;
}

export interface PoolResponse {
  /** False when nothing has used the pool on this home yet. */
  present: boolean;
  size: number;
  inUse: number;
  /** Why the size is what it is, in one sentence. */
  reason: string;
  /** False on Windows: no processor time is measured there, so weights stay as declared. */
  cpuMeasured: boolean;
  /** `limits.work` as it is in force. */
  settings: {
    units: number;
    size: "fixed" | "learn";
    weights: "learn" | "declared";
  };
  holders: PoolCommandView[];
  waiters: PoolCommandView[];
  /** The measured commands, newest first; only with `?history=1`. */
  history?: PoolKeyView[];
}
