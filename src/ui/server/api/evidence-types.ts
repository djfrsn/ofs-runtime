/**
 * The answers of the evidence routes (`evidence.ts`): the acceptance criteria of a task with what
 * the review and the proofs say of each, the decisions its stages recorded, and what `ofs verify`
 * finds for it. No answer names a folder of this machine: a file is named as the log names it,
 * relative to its repository or to the evidence folder.
 */

/** What the last review of the task answered for one criterion (docs/review.md). */
export interface CriterionReviewView {
  met: boolean;
  /** What the review found, in a sentence; "" when it gave none. */
  evidence: string;
  /** The files and lines that show it, as the review lists them; absent when it named none. */
  places?: { file: string; line: number }[];
  /** On a criterion that is not met: nothing shows it either way. Absent on one that fails. */
  shown?: false;
}

/** One command the runtime ran for a proof. */
export interface ProofRunView {
  /** What the run was: `head`, `base`, `viewport 1280x720`, `setup head`. */
  label: string;
  command: string;
  /** The commit it ran on, in full. */
  commit: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  /**
   * Where its output is read: the event of the evidence and the path of the text in it, for
   * `GET /api/task/<id>/text/<event>?path=<path>`.
   */
  output: { event: string; path: string };
}

/** A file the runtime kept as evidence: a screenshot, a video, an artifact. */
export interface ProofFileView {
  /** As the log names it: relative to the evidence folder, or to the repository. */
  path: string;
  mediaType: string;
  size: number;
  viewport?: { width: number; height: number };
}

/** The proof of one criterion under the plan in force, as the runtime last collected it. */
export interface CriterionProofView {
  /** `command`, `test`, `screenshot`, `video`, `metric`, `artifact`, `human`; null without a proof. */
  type: string | null;
  /** `not_collected` while the runtime has collected nothing for it under the plan. */
  status: "passed" | "failed" | "unproven" | "needs_human" | "not_collected";
  /** Why it failed, or what its status means. */
  reason: string;
  repository?: string;
  baseCommit?: string;
  headCommit?: string;
  runs: ProofRunView[];
  files: ProofFileView[];
  /** Test files of the proof that the task changed or deleted after the base commit. */
  tamper: { file: string; change: "modified" | "deleted" }[];
}

export interface EvidenceCriterionView {
  id: string;
  text: string;
  /** Absent while no review answered this criterion, or the criteria were replaced since. */
  review?: CriterionReviewView;
  /** Absent for a task without a proof plan. */
  proof?: CriterionProofView;
}

/** The review the answers per criterion are from: the last accepted one of the task. */
export interface EvidenceReviewView {
  stage: string;
  visit: number;
  at: string;
  verdict: "approved" | "changes_requested";
  /** Who reviewed, as the event records it. */
  adapter?: string;
  model?: string;
  /** The review was skipped for low risk, and answered nothing per criterion. */
  skipped: boolean;
}

/** The proof plan of the task (docs/proof.md). */
export interface EvidencePlanView {
  digest: string;
  stage: string;
  gate: string;
  approved: boolean;
  approvedBy?: string;
}

/** One recorded decision of a stage (`x-ofs.decisions`, docs/execution.md). */
export interface EvidenceDecisionView {
  id: string;
  unclear: string;
  chosen: string;
  alternative: string;
  where?: string;
  changes?: string;
  stage: string;
  visit: number;
  at?: string;
  worker?: string;
  model?: string;
  /** The later decision that replaced it; absent while it is open. */
  changedBy?: string;
  /** The gates whose answer named it. */
  namedIn?: string[];
}

/** The list of criteria a worker proposed for the task (docs/review.md, "Criteria the factory proposes"). */
export interface CriteriaProposalView {
  criteria: { id: string; text: string }[];
  /** Who proposed, in the runtime's words: `role foreman (claude-code/sonnet)`. */
  by: string;
  stage?: string;
  at?: string;
  /** The gate that approves the list; absent for a list in force as proposed. */
  gate?: string;
  /** The list waits at its gate, and is not in force. */
  waiting: boolean;
  /** Why the list is empty: the worker returned none the task can take. */
  problem?: string;
}

/** Where the criteria in force are from, when an answer or a proposal put them in force. */
export interface CriteriaChangeView {
  /** The gate of the answer; absent for a list in force as a worker proposed it. */
  gate?: string;
  /** Who answered, in the runtime's words: `human`, `foreman (delegate)`. */
  by: string;
  at?: string;
  /** Who proposed the list the answer approved. */
  proposedBy?: string;
}

/** What happened to one criterion, oldest first, as `ofs show` prints it under "criteria changes". */
export interface CriterionHistoryView {
  id: string;
  /** Its latest text. */
  text: string;
  removed: boolean;
  steps: {
    what: "added" | "changed" | "removed" | "proposed" | "approved";
    text?: string;
    at?: string;
    by?: string;
    gate?: string;
  }[];
}

/** `GET /api/task/<id>/evidence`. */
export interface TaskEvidenceResponse {
  /** The criteria in force, in their order; empty for a task that has none. */
  criteria: EvidenceCriterionView[];
  /** Where the criteria in force are from: given with the request, or with an answer at a gate. */
  criteriaFrom: "request" | "answer" | "plan" | "none";
  /** The answer or the proposal the criteria in force are from; absent for those of the request. */
  change?: CriteriaChangeView;
  /** The latest list a worker proposed; absent for a task nothing was proposed for. */
  proposal?: CriteriaProposalView;
  /**
   * Every criterion the task has had, removed ones too, with what happened to each. Empty while
   * no answer changed the criteria and none were proposed.
   */
  history: CriterionHistoryView[];
  review?: EvidenceReviewView;
  /** Null for a task that runs under no proof plan. */
  plan: EvidencePlanView | null;
  /** What was not proven, in the runtime's sentences (`proofSummary`); empty without a plan. */
  notProven: string[];
  /** Whether `GET /api/task/<id>/sheet` answers for this task. */
  sheet: boolean;
  decisions: EvidenceDecisionView[];
}

/** One difference between a task's tables and its log, as `ofs verify` prints it. */
export interface VerifyDifferenceView {
  kind: string;
  message: string;
}

/** `GET /api/task/<id>/verify`: `ofs verify <task>` as a read. It changes nothing. */
export interface TaskVerifyResponse {
  /** This server's clock when it compared. */
  checkedAt: string;
  /** Events of the task the comparison read. */
  events: number;
  consistent: boolean;
  differences: VerifyDifferenceView[];
}
