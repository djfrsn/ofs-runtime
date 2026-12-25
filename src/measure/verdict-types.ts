/**
 * What follows from a benchmark run, as data and in words (docs/measure.md, "The verdict"). It is
 * worked out once, when the report is written (`verdict.ts`); the report, the command line, the
 * server and the page all show this and work out nothing of their own. Types alone, because the
 * page reads them too.
 */

/** Where a number likely is: 95% of the draws of the run's tasks are between the two. */
export interface LikelyRange {
  low: number;
  high: number;
}

export interface VerdictScore {
  /** From 0 to 1. */
  value: number;
  /** Absent for a run that is too small to give one. */
  range?: LikelyRange;
  /** What the value is made of and its range: `52 of 60, likely between 73% and 97%`. */
  text: string;
}

/**
 * What a trial of a configuration cost on average, over its trials that ran; the attempts that were
 * cut before them are in it.
 */
export interface VerdictCost {
  /** A lower bound when it is not `known`; null when no trial ran. */
  usd: number | null;
  /** Every trial that ran, and every attempt before it, reported what it cost. */
  known: boolean;
  /** `$5.20`, `≥ $0.48` or `Not known`. */
  text: string;
  /** What the number is of: `A trial`, or for how many trials or earlier attempts it is not whole. */
  note: string;
}

/** How close the judge of the grades is to the model that did the work. */
export type JudgeCloseness = "Same model" | "Same company" | "Other company";

export interface VerdictConfiguration {
  name: string;
  /** Trials whose checks passed, of those that count. */
  passed: number;
  counted: number;
  /** Null when no trial of it counts. */
  correctness: VerdictScore | null;
  /** Of a validated scorer only. */
  quality?: VerdictScore;
  overall: VerdictScore | null;
  cost: VerdictCost;
  /** Trials of it that ran out of time; absent in a report of an earlier version. */
  outOfTime?: number;
  /** The mean time of the agent's run, `24m`; absent when no trial has one. */
  time?: string;
  /** With `quality`, when the report says which models ran. */
  judge?: JudgeCloseness;
}

export interface VerdictCell {
  configuration: string;
  passed: number;
  /** Zero when no trial of the cell counts. */
  counted: number;
  /** The mean grade of a validated scorer. */
  grade?: number;
}

export interface VerdictTask {
  slug: string;
  title: string;
  /** It failed in every configuration: a person should look whether the task has a fault. */
  check?: true;
  /** One for each configuration, in the order of `configurations`. */
  cells: VerdictCell[];
}

/** The configuration that is named for something. */
export interface VerdictPick {
  /** Absent when none is, and `text` says why. */
  name?: string;
  /** Its Overall and its cost: `0.89 · $5.20`. */
  value?: string;
  text: string;
}

export interface VerdictRecommendation {
  /** The best Overall, when its lead over every other one is above 0; else there is no clear winner. */
  winner?: string;
  /** The two the text is about, and the range of the first one's lead over the second. */
  lead: LikelyRange & { of: string; over: string };
  text: string;
  efficient: VerdictPick;
  /** With a clear winner: what each cheaper configuration gives up, and for what part of the cost. */
  trades: string[];
  cheapest: VerdictPick;
  /** Which configurations have trials whose cost nobody knows. */
  unknownCost?: string;
}

export interface BenchVerdict {
  /** Absent when the run says nothing about which is better: `why` has the reason. */
  recommendation?: VerdictRecommendation;
  why?: string;
  summary: string;
  trials: {
    counted: number;
    planned: number;
    /** What a reader has to know of the others: `2 never started: the provider refused`. */
    notes: string[];
  };
  /** What Overall is made of. */
  overall: string;
  /** The validated scorer the grades are of. */
  quality?: { scorer: string; judge: string };
  configurations: VerdictConfiguration[];
  tasks: VerdictTask[];
  /** The tasks that failed in every configuration, in a sentence. */
  check?: string;
}
