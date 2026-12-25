/**
 * Payloads of the events of the steps a factory declares on its blueprint: `x-ofs.finally`, run
 * at each end of a task, and `x-ofs.setup`, run once before its first stage (docs/execution.md).
 * Kept apart from `events.ts` so that file stays small; every type is documented in
 * `docs/events.md`.
 */
import type { FinallyOutcome, TextRef } from "./event-payloads.js";
import type { TaskStatusValue } from "./events.js";
import type { ProposalPayloadMap } from "./proposal-types.js";

/** With the event of a stage that proposes criteria (`proposal-types.ts`), which reaches the log's types through here. */
export interface StepPayloadMap extends ProposalPayloadMap {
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
    /** Where it ran (`src/model/place.ts`); absent in a log written before it was recorded: `local`. */
    place?: string;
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
  /**
   * The steps an end has still to run, written once per end before the first of them. The log
   * holds a step's name nowhere else until it starts, and the factory's files may change before
   * another process looks at the end: this is how that process knows what it does not run.
   */
  "finally.owed": {
    end: TaskStatusValue;
    endSeq: number;
    /** Names of the steps, in order. */
    steps: string[];
  };
  /**
   * Steps of `finally.owed` that never started and that a later process did not run, because the
   * factory's files are not the ones the task ran under. Written once per end.
   */
  "finally.not_run": {
    end: TaskStatusValue;
    endSeq: number;
    /** Names of the steps, in order. */
    steps: string[];
    /** The digest the task ran under, and the digest of the files that process found. */
    from: string;
    to: string;
    reason: string;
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
    /** Where it ran (`src/model/place.ts`); absent in a log written before it was recorded: `local`. */
    place?: string;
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
