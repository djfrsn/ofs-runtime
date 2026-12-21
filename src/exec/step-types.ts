/**
 * Payloads of the events of the steps a factory declares on its blueprint: `x-ofs.finally`, run
 * at each end of a task, and `x-ofs.setup`, run once before its first stage (docs/execution.md).
 * Kept apart from `events.ts` so that file stays small; every type is documented in
 * `docs/events.md`.
 */
import type { FinallyOutcome, TextRef } from "./event-payloads.js";
import type { TaskStatusValue } from "./events.js";

export interface StepPayloadMap {
  // --- the steps of `x-ofs.finally` --------------------------------------------
  /**
   * Written on its own right before one step starts, so a log that holds it without a
   * `finally.ended` says the process died while the step ran: that step is not run again.
   */
  "finally.started": {
    /** The end the step belongs to, and the sequence number of the event of that end. */
    end: TaskStatusValue;
    endSeq: number;
    step: string;
    /** Position of the step in `x-ofs.finally` (0-based). */
    index: number;
    shell: string;
    command: string;
    cwd?: string;
  };
  /** One step ended, however it ended. Nothing about the task's status or result changes. */
  "finally.ended": {
    end: TaskStatusValue;
    endSeq: number;
    step: string;
    index: number;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    result: FinallyOutcome;
    /** Standard output and error, as a check's output: a blob. */
    output: TextRef;
    /** What went wrong; absent when `result` is `success`. */
    reason?: string;
  };
  // --- the steps of `x-ofs.setup` ----------------------------------------------
  /**
   * One step of the setup ran, once per task before its first stage. A `success` for every step
   * is what says the setup is done; a step that did not succeed fails the task.
   */
  "setup.ran": {
    step: string;
    /** Position of the step in `x-ofs.setup` (0-based). */
    index: number;
    shell: string;
    command: string;
    cwd?: string;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    result: FinallyOutcome;
    /** Standard output and error, as a check's output: a blob with its head and tail. */
    output: TextRef;
    /** What went wrong; absent when `result` is `success`. */
    reason?: string;
  };
}
