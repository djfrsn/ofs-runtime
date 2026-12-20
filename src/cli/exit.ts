/**
 * The exit codes of every command. This module imports nothing: `program.ts` reads it while it
 * registers the commands, and a module there must pull in no implementation (decision
 * D-start-1). Printing an error is `report-error.ts`, which reaches the error types.
 */

/** Exit codes of every command. */
export const EXIT = {
  /** Done: a task completed, or waits at a gate as designed. */
  ok: 0,
  /** A task failed or was cancelled, a run stopped with an error, or a check (doctor) failed. */
  failed: 1,
  /** Usage or configuration error: bad arguments, unknown ids, an invalid or unrunnable factory, a bad config. */
  usage: 2,
} as const;
