/** Payloads of the events of scorers and benchmarks (`docs/events.md`). */
import type { Actor } from "../actor.js";
import type {
  BenchCheckPayload,
  FinallyOutcome,
  ReviewIndependence,
  ScoredCode,
  ScoreTarget,
  TextRef,
} from "../event-payloads.js";

/**
 * What stands in a score's event in the place of its grade while the scorer is not validated.
 * Only a reader's copy of the event has it (`src/measure/veil.ts`); the stored event is complete.
 */
export interface HiddenGrade {
  /** Why the scorer is not validated, or why its validation does not cover this grade. */
  why: string;
  /** How many tasks the scorer graded. */
  graded: number;
  /** How many labels a person gave, and how many its validation needs. */
  labelled: number;
  needs: number;
  /** What its judge calls cost, in words. */
  cost: string;
}

export interface MeasurePayloadMap {
  // --- measure: scorers and benchmarks (written after a task's run; never change task state) ---
  /** The judge answered with a label the scorer does not define, or no valid result; it is asked again. */
  "score.rejected": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    attempt: number;
    reason: string;
    hidden?: HiddenGrade;
  };
  /**
   * A scorer's verdict. `validated` is false until the scorer has a passing agreement record for
   * this rubric and this model of the judge.
   */
  "score.recorded": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    label: string;
    score: number;
    passingScore: number;
    passed: boolean;
    reason: string;
    validated: boolean;
    /** sha256 of the rubric (Markdown body), the labels and the version of what the judge reads. */
    rubricDigest: string;
    /**
     * The judge's model (the envelope's) against the one that did the work. Absent for a benchmark
     * trial and in a log from before it was recorded; so is `code`.
     */
    independence?: ReviewIndependence;
    code?: ScoredCode;
    /** Judge turns it took (1 + re-asks). */
    attempts: number;
    actor?: Actor;
    /** In a reader's copy alone, which then has no `label`, `score`, `passed` and `reason`. */
    hidden?: HiddenGrade;
  };
  /**
   * The judge was asked a second time about a task it had scored (`ofs score repeat`), in a new
   * conversation. It measures the judge and is no score: the `score.recorded` before it stands.
   */
  "score.repeated": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    /** The run this call belongs to, and how many calls make a run whole. */
    run: string;
    of: number;
    /** The id of the `score.recorded` it is compared with. */
    first: string;
    /** Whether the judge gave the same label as the first time. */
    same: boolean;
    label: string;
    score: number;
    passed: boolean;
    reason: string;
    rubricDigest: string;
    attempts: number;
    actor?: Actor;
    /** As in `score.recorded`; `same` stays. */
    hidden?: HiddenGrade;
  };
  /** The judge gave no valid label within the bound; no score. */
  "score.failed": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    attempts: number;
    reason: string;
    /** The run of `ofs score repeat` the call belonged to; absent for a score. */
    run?: string;
    actor?: Actor;
    hidden?: HiddenGrade;
  };
  /** A step of the factory's `x-ofs.setup`, run in one of the two copies of a benchmark trial. */
  "bench.setup.ran": {
    /** `agent`: the copy the agent works in, before it starts. `exam`: the copy its change is graded in. */
    copy: "agent" | "exam";
    step: string;
    command: string;
    result: FinallyOutcome;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    output: TextRef;
    reason?: string;
  };
  /** A benchmark task's code check (outcome), run on the agent's change in a second, fresh copy. */
  "bench.check.ran": BenchCheckPayload;
  /** The end of a benchmark trial (only in the benchmark store). */
  "bench.trial.ended": {
    runId: string;
    suite: string;
    configuration: string;
    task: string;
    trial: number;
    outcome: string;
    reason?: string;
    /** Files of the exam the agent's change touched; the exam's own version was used. */
    examTouched?: string[];
    /** Pages of the task's own repositories the agent opened on the web. */
    ownPages?: string[];
  };
}
