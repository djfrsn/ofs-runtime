/**
 * NOT SERVED YET. The shapes the control room will read once a factory can have an autonomy policy
 * (`docs/roadmap.md`, 0.2.12 for a policy that only records and 0.2.13 for one that may keep a gate
 * closed). No handler answers them and nothing in the runtime writes what they are read from: the
 * parts of the control room that draw them are fed from made-up answers of these shapes, in its
 * workbench only (`docs/decisions/gates-and-autonomy.md`).
 *
 * `GET /api/task/<id>/assessments` will answer `TaskAssessmentsResponse`, read from the task's
 * `autonomy.assessed` events; `GET /api/factory/<id>/autonomy` will answer
 * `AutonomyPolicyResponse`, read from the factory's file and from every task's assessments and
 * answers at the gate. Neither names a path of this machine: a file is named within the factory.
 */

/** What a step, a vote or the whole assessment said. */
export type AutonomySays = "no-person" | "person";

/** One fact of step 1 or one rule of step 2, and what was found. */
export interface AutonomyFactView {
  /** As the factory's file names it: `checks-passed-first-run`, `paths`, `minDiffLines 800`. */
  name: string;
  /** It speaks for going on without a person. */
  holds: boolean;
  /** What was found, in words. */
  detail: string;
}

/** One vote of the judge, each asked in a conversation of its own. */
export interface AutonomyVoteView {
  says: AutonomySays;
  reason: string;
  model: string;
  /** How long the vote took, in milliseconds. */
  durationMs: number;
}

/** The record of a policy at one time: what makes it valid for keeping a gate closed. */
export interface AutonomyRecordView {
  /** Answers of a person at the gate under the policy's current digest. */
  labelled: number;
  /** How many it needs. */
  needed: number;
  /** Assessments that said `no-person`, among the labelled. */
  noPersonCalls: number;
  /** Of those, how many a person then answered with anything but the gate's approval. */
  misses: number;
  /** The share of misses it may have, in percent. */
  missLimitPercent: number;
  /** Labelled answers that agree with what the policy said. */
  agreed: number;
}

/** What a policy said of one gate of one task (`autonomy.assessed`). */
export interface AutonomyAssessmentView {
  gate: string;
  /** The stage the gate stands after. */
  stage?: string;
  /** The scorer that judges, by name. */
  scorer: string;
  /** The digest of the policy that decided: the file's part and the scorer's file. */
  digest: string;
  /** `shadow` recorded and the gate opened as before; `enforce` kept it closed on `no-person`. */
  mode: "shadow" | "enforce";
  says: AutonomySays;
  /** The step that decided, and for steps 1 and 2 the fact or rule that sent it to a person. */
  decidedBy: { step: 1 | 2 | 3; name?: string };
  /** Step 1, read from the log. */
  require: AutonomyFactView[];
  /** Step 2, rules over the diff. Empty when step 1 had already decided. */
  never: AutonomyFactView[];
  /** Step 3. Absent when an earlier step had already decided. */
  judge?: { votesNeeded: number; votes: AutonomyVoteView[] };
  at: string;
  /** The policy's record when it decided. */
  record: AutonomyRecordView;
  /** What a person then answered at the gate, or labelled the task with afterwards. */
  label?: { answer: string; miss: boolean };
}

export interface TaskAssessmentsResponse {
  /** Oldest first. */
  assessments: AutonomyAssessmentView[];
}

/** A setting of the policy and where it is written, within the factory: `factory.yaml:83`. */
export interface AutonomySourceView {
  file: string;
  line: number;
}

/** One assessment in the policy's own record, with the task it was of. */
export interface AutonomyRowView {
  task: string;
  /** The task's name, or its request's first line. */
  name: string;
  gate: string;
  at: string;
  digest: string;
  /** Under an older digest: shown, and not counted. */
  counted: boolean;
  decidedBy: { step: 1 | 2 | 3; name?: string; votes?: string };
  says: AutonomySays;
  /** What the person answered; absent while nobody has. */
  answer?: string;
  miss: boolean;
}

/** What the policy would have done over earlier tasks (`ofs autonomy replay`). */
export interface AutonomyReplayView {
  at: string;
  digest: string;
  tasks: number;
  wouldSkip: number;
  /** Sent to a person by step 1 and by step 2, with the fact or rule that sent most. */
  byStep: {
    step: 1 | 2;
    tasks: number;
    most?: { name: string; tasks: number };
  }[];
}

export interface AutonomyPolicyResponse {
  gate: string;
  stage: string;
  /** The gate's answers, the one the policy gives first. */
  answers: string[];
  mode: "shadow" | "enforce";
  modeSource: AutonomySourceView;
  gateSource: AutonomySourceView;
  digest: string;
  changedAt: string;
  /** Step 1: every fact that must hold. */
  require: { name: string; about: string }[];
  /** Step 2: what always goes to a person. */
  never: {
    paths: string[];
    dependencyChange: boolean;
    minDiffLines: number | null;
  };
  /** Step 3. */
  judge: {
    scorer: string;
    /** The scorer's file, within the factory. */
    file: string;
    votes: number;
    model: string;
    /** The first lines of the rubric. */
    rubric: string;
    source: AutonomySourceView;
  };
  autoMerge: boolean;
  record: AutonomyRecordView;
  /** Newest first. */
  assessments: AutonomyRowView[];
  /** How many assessments there are in all, of which `assessments` are the newest. */
  total: number;
  replay?: AutonomyReplayView;
}
