/**
 * The payload of the event of a check that somebody made of a task's change after it was merged
 * (`ofs qa`, docs/review.md, "What was found after the merge").
 */
import type { FindingCategory, FindingSeverity } from "../../review/judge.js";
import type { IntervenedBy } from "../event-payloads.js";

/** How a check ended: it found nothing, it found a problem, or it could not be made. */
type QaResult = "accepted" | "returned" | "not-checked";

/** One problem a check found. */
export interface QaFinding {
  /** Absent, like `category`, only while the problem is not sorted yet (`fix`). */
  severity?: FindingSeverity | undefined;
  category?: FindingCategory | undefined;
  /** What is wrong. */
  what: string;
  /** How it was seen: a command, a test, a picture's name. */
  shown?: string | undefined;
  file?: string | undefined;
  line?: number | undefined;
  /**
   * What the task's reviewer had said of it, as the one who recorded it says. Absent: not
   * compared, or not sorted yet where `severity` and `category` are absent too.
   */
  review?: "blocked" | "noted" | "silent" | undefined;
  /** How it is known that this task caused it; absent reads as `said`. */
  cause?: "first-red" | "reproduced" | "said" | undefined;
  /** With `first-red` and `reproduced`: the commit before the task's, where it is still right. */
  before?: string | undefined;
}

export interface QaPayloadMap {
  /** One check of the task's change. It may follow the task's end and changes nothing about it. */
  "qa.recorded": IntervenedBy & {
    /** Which check of this task it is, from 1. A correction has the number of the one it replaces. */
    cycle: number;
    result: QaResult;
    /** What was looked at. Absent when none was named and the log knows no landed commit. */
    commit?: string | undefined;
    note?: string | undefined;
    /** At least one for a `returned` check, none for any other. */
    findings: QaFinding[];
    /** Groups the records one QA run made on several tasks. */
    run?: string | undefined;
    /** The check this record takes the place of; always the same number as `cycle`. */
    replaces?: number | undefined;
    /** The task that was started for what the check found. */
    fix?: string | undefined;
  };
}
