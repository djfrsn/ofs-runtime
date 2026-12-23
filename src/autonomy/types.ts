/**
 * The events of a gate's autonomy policy (`x-ofs.autonomy`, docs/autonomy.md) and the shapes they
 * are built from. Types only, so the event map can join them without loading the feature.
 */

/** A fact the policy may require, each computed from the task's events (`facts.ts`). */
export type RequireFact =
  | "checks-passed-first-run"
  | "criteria-proven"
  | "review-approved"
  | "no-rework";

export type AutonomyResult = "no-person" | "person";

/** The only mode of this version: record what the policy would have done, change nothing. */
type AutonomyMode = "shadow";

export interface AutonomyFact {
  name: RequireFact;
  holds: boolean;
  /** What the log says, in the runtime's own words: never an agent's text. */
  detail: string;
}

/** Which of the three steps decided, the rule of it, and why. */
export interface AutonomyDecision {
  /** `require`: a required fact. `never`: an "always a person" rule. `judge`: the judge. */
  step: "require" | "never" | "judge";
  /** The fact's name; `rule <n>`; `vote <n>`, `all votes`, `diff-size`, `no-diff` or `no-judge`. */
  rule: string;
  reason: string;
}

/** One vote: a label the judge gave, or why its turn gave none. */
export interface AutonomyVote {
  /** Counted from 1. */
  vote: number;
  /** The judge's conversation; every vote has its own. */
  sessionKey: string;
  /** Absent when the turn failed, was cut or gave no valid answer. */
  label?: AutonomyResult;
  /** The judge's reason, or what went wrong with the turn. */
  reason: string;
}

/** The change the policy was read against: the commits, and how much of it there is. */
export interface AssessedDiff {
  repos: Array<{ repository: string | null; base: string; head: string }>;
  files: number;
  lines: number;
  bytes: number;
}

export interface AutonomyPayloadMap {
  /**
   * One vote, written as it is given and in one transaction with its turn. A run that stops
   * between two votes goes on after the ones the log holds instead of asking them again.
   */
  "autonomy.voted": AutonomyVote & {
    gate: string;
    visit: number;
    /** sha256 of the judge's whole prompt: a vote counts only for the evidence it was given on. */
    promptDigest: string;
  };
  /** What the policy of a gate would have done, written in the step that opens the gate. */
  "autonomy.assessed": {
    gateId: string;
    gate: string;
    visit: number;
    mode: AutonomyMode;
    result: AutonomyResult;
    decided: AutonomyDecision;
    /** The facts the policy requires, in its order. */
    facts: AutonomyFact[];
    /** The votes given, in order; empty when an earlier step decided. */
    votes: AutonomyVote[];
    /** The scorer that holds the policy, and the model its judge runs on when it has one. */
    judge: string;
    model?: string;
    /** sha256 of the policy (`policy.ts`): an edited policy is another one, with its own record. */
    policyDigest: string;
    /** Absent when a required fact decided (no diff was read) and when there is no diff. */
    diff?: AssessedDiff;
  };
}
