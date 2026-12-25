/** Payloads of the events of command stages (`docs/events.md`). */
import type { CommandOutcome, TextRef } from "../event-payloads.js";

export interface CommandPayloadMap {
  // --- command stages (`x-ofs.run`, docs/execution.md) ---------------------
  /**
   * Written on its own right before the command of a command stage starts, so a log that holds
   * it without a `command.ended` says the runtime died while the command ran (the crash rule).
   */
  "command.started": {
    visit: number;
    shell: string;
    command: string;
    /** `x-ofs.run.cwd` as written; absent when the stage took the default folder. */
    cwd?: string;
    /** The outputs file of this run, relative to the factory folder. */
    outputsFile: string;
    /** Which run of this visit it is (1-based); absent for a stage without `x-ofs.run.retry`. */
    run?: number;
    /** Where it ran (`src/model/place.ts`); absent in a log written before it was recorded: `local`. */
    place?: string;
  };
  /** The command of a command stage ended, however it ended. */
  "command.ended": {
    visit: number;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    /** What the end was: the exit code's mapping, or why there is no usable result. */
    result: CommandOutcome;
    /** Standard output and error, as a check's output: a blob, never read as outputs. */
    output: TextRef;
    /** Why the stage failed; absent when `result` is `success` or `retry`. */
    reason?: string;
    /** Which run of this visit it was (1-based); absent for a stage without `x-ofs.run.retry`. */
    run?: number;
  };
  /** A run ended with a code mapped to `retry`: the due time and what it waits for (830). */
  "command.retry_scheduled": {
    visit: number;
    /** The run that just ended (1-based). */
    run: number;
    exitCode: number | null;
    intervalSeconds: number;
    /** ISO time of the next run: the time the runtime waits for, not an interval it adds. */
    dueAt: string;
    /** ISO time of the first start of the command in this visit: what the timeout counts from. */
    firstStartedAt: string;
    maxRuns?: number;
    timeoutSeconds?: number;
    unchangedSeconds?: number;
    note?: string;
  };
}
