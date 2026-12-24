/** What a caller whose git command may meet a lock file gives (`git-locks.ts`, D-dead-lock-1). */
import type { Holders } from "./git-holders.js";

/** The payload of `workspace.lock_removed`. */
export interface LockRemovedPayload {
  /** Absolute path of the removed file. */
  file: string;
  /**
   * The rule it was judged by: `own` for the index lock of the task's own worktree, `shared` for
   * every other lock, `unfinished` for the mark of a `git worktree add` that was killed.
   */
  rule: "own" | "shared" | "unfinished";
  /** How long ago the file last changed. */
  ageMs: number;
  /** Why no live git holds it. */
  reason: string;
}

/** How long things take: `LOCK_TIMES` in `git-locks.ts`; tests use shorter ones. */
export interface LockTimes {
  /** Between two looks at a lock. */
  pollMs: number;
  /** How long the index lock of a task's own worktree must not have changed. */
  ownQuietMs: number;
  /** The same for every other lock. */
  sharedQuietMs: number;
  /** How long locks may hold up one git command before its step ends. */
  waitMs: number;
}

/** What the run of a task gives to the git commands made for it. */
export interface LockAsk {
  /**
   * Writes the removal to the task's log. Called just before the file is removed, so a process
   * killed in between leaves an event too many and never a removal without one. Throwing keeps
   * the file.
   */
  removing: (removed: LockRemovedPayload) => void;
  /** Ends a wait: the task was cancelled, or its runner quits. */
  signal?: AbortSignal | undefined;
  times?: Partial<LockTimes> | undefined;
  /** For tests: what the system says of its processes. */
  holders?: Holders | undefined;
}
