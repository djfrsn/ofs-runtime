/**
 * The payloads of the events of a check of a task's change after it was merged: the check as it is
 * recorded (`ofs qa`, docs/review.md, "What was found after the merge"), and the task of an agent
 * that makes one (`ofs qa check`, "An agent that checks after the merge").
 */
import type { FindingCategory, FindingSeverity } from "../../review/judge.js";
import type { IntervenedBy, ReviewIndependence } from "../event-payloads.js";
import type { ReviewPayloadMap } from "./review.js";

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

/** The agent that made a check. */
export interface QaChecker {
  /** The QA task it worked in. */
  task: string;
  adapter: string;
  model: string;
  reasoningLevel?: string | undefined;
  /** Of the change's author, as for a reviewer (`review.assigned`). */
  independence: ReviewIndependence;
  /** Whether this model had reviewed the task itself: it checks in a new conversation then. */
  reviewed: boolean;
}

/** What the checker found of one of the reviewer's blocking findings. */
export interface QaReviewed {
  /** The finding in the reviewer's words. */
  what: string;
  file?: string | undefined;
  line?: number | undefined;
  verdict: "real" | "false-alarm" | "unclear";
  shown: string;
}

export interface QaPayloadMap {
  /**
   * In the log of a QA task, written with it: the finished task it checks, the commit that task
   * landed, and the commit before it.
   */
  "qa.asked": IntervenedBy & {
    task: string;
    commit: string;
    before: string;
  };
  /**
   * In the log of a QA task: who checks. The fields are those of `review.assigned`, whose rules
   * choose; `reviewed` is as on the check's `checker`.
   */
  "qa.assigned": ReviewPayloadMap["review.assigned"] & { reviewed: boolean };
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
    /** The agent that made it; absent on a check somebody recorded. A correction keeps it. */
    checker?: QaChecker | undefined;
    /** Set on the record the checker's second step wrote: it holds what the review had said. */
    compared?: true | undefined;
    /** The reviewer's blocking findings the checker looked at, for false alarms. */
    reviewed?: QaReviewed[] | undefined;
  };
}
