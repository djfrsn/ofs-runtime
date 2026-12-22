/**
 * Types of the proof feature: the `x-proof` record a plan stage returns, and the payloads of the
 * `proof.*` events. Every payload is documented in `docs/events.md` and `docs/proof.md`.
 */
import type { Actor } from "../exec/actor.js";
import type { TextRef } from "../exec/events.js";

const PROOF_TYPES = [
  "command",
  "test",
  "screenshot",
  "video",
  "metric",
  "artifact",
  "human",
] as const;
export type ProofType = (typeof PROOF_TYPES)[number];

export interface Viewport {
  width: number;
  height: number;
}

/** Fields every proof may carry. */
interface ProofBase {
  /** `owner/name` (or `forge:owner/name`) of the repository the proof runs in. Default: the task's only repository. */
  repository?: string;
  /** Kill each run of the proof after this many seconds (default 600). */
  timeoutSeconds?: number;
}

interface CommandProof extends ProofBase {
  type: "command";
  /** Shell command; exit code 0 passes. */
  run: string;
}

interface TestProof extends ProofBase {
  type: "test";
  /** Shell command that runs the named tests. Must fail on the base commit and pass on the head commit. */
  run: string;
  /** The test files (relative paths). Their head version is laid over the base checkout. */
  files: string[];
}

interface ScreenshotProof extends ProofBase {
  type: "screenshot";
  /** The factory's own browser script; run once per viewport. Its exit code is the assertion. */
  run: string;
  viewports: Viewport[];
  /** Image files the script writes, relative to `$OFS_EVIDENCE_DIR`. */
  files: string[];
}

interface VideoProof extends ProofBase {
  type: "video";
  run: string;
  /** Optional: run once per viewport; without, once with no viewport variables. */
  viewports?: Viewport[];
  /** Video files the script writes, relative to `$OFS_EVIDENCE_DIR`. */
  files: string[];
}

interface MetricProof extends ProofBase {
  type: "metric";
  /** Prints the metric: the last non-empty line of its output must be a number. */
  run: string;
  /** Which way is better. */
  direction: "lower" | "higher";
  /** Absolute bound on the head value: at most (lower) or at least (higher). */
  bound?: number;
  /** Required improvement against the base commit, in the metric's units (0: not worse; negative: a tolerated regression). */
  minChange?: number;
}

interface ArtifactProof extends ProofBase {
  type: "artifact";
  /** File in the head commit (relative path). */
  path: string;
  /** Expected sha256 of the file (lowercase hex). */
  digest?: string;
  /** Or: a command that checks the file (`$OFS_ARTIFACT` holds its path); exit 0 passes. */
  run?: string;
}

interface HumanProof extends ProofBase {
  type: "human";
  /** What the person checks. */
  instructions?: string;
}

export type Proof =
  | CommandProof
  | TestProof
  | ScreenshotProof
  | VideoProof
  | MetricProof
  | ArtifactProof
  | HumanProof;

/** One acceptance criterion of a plan. `proof: null` only when the factory allows unproven criteria. */
export interface PlanCriterion {
  id: string;
  text: string;
  proof: Proof | null;
}

/** The normalised `x-proof` record (agent-supplied status or evidence removed). */
export interface ProofPlan {
  criteria: PlanCriterion[];
}

export type CriterionStatus = "passed" | "failed" | "unproven" | "needs_human";

/** One command the runtime ran for a criterion. */
export interface ProofRun {
  /** What the run was: `head`, `base`, `viewport 1280x720`, `setup head`, `mutation src/a.ts`, `artifact check`. */
  label: string;
  command: string;
  /** The commit checked out for the run. */
  commit: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  /** Combined stdout and stderr (tail of at most 16000 characters), always a blob, with head and tail excerpts. */
  output: TextRef;
}

/** A file the runtime kept as evidence (screenshot, video, artifact). */
export interface EvidenceFile {
  /** Relative to `$OFS_EVIDENCE_DIR` (screenshot, video) or to the repository (artifact). */
  path: string;
  viewport?: Viewport;
  sha256: string;
  size: number;
  /** `blobs/<sha256>` relative to the factory folder, or null when the file was over the size cap (50 MiB). */
  blob: string | null;
  /** From the file extension; `application/octet-stream` when unknown. */
  mediaType: string;
}

export interface MetricResult {
  direction: "lower" | "higher";
  bound?: number;
  minChange?: number;
  head: number | null;
  base?: number | null;
}

export interface MutationResult {
  /** Changed source files that were reverted one at a time (at most 20). */
  reverted: string[];
  /** Reverts that made the proof fail. */
  killed: string[];
  /** Reverts after which the proof still passed. */
  survived: string[];
  /** Changed source files not tried because of the limit. */
  skipped: number;
}

// ---------------------------------------------------------------------------
// Event payloads
// ---------------------------------------------------------------------------

export interface ProofPlanRecordedPayload {
  visit: number;
  /** sha256 of the canonical JSON of `plan`. */
  planDigest: string;
  /** The gate on this stage whose approving answer approves the plan. */
  gate: string;
  /** Answers of that gate that approve the plan. */
  approve: string[];
  plan: ProofPlan;
  /** Ids of criteria without a proof method (carried as unproven; only when the factory allows it). */
  unproven: string[];
  /** Every command the runtime will run for the plan, in order, as the person approves it. */
  commands: string[];
}

export interface ProofPlanApprovedPayload {
  planDigest: string;
  /** The plan stage and its visit. */
  planStage: string;
  planVisit: number;
  gateId: string;
  gate: string;
  choice: string;
  by: string;
  /** Who gave the approving answer, as its `gate.answered` records them. */
  actor?: Actor;
}

export interface ProofAgentEvidenceIgnoredPayload {
  visit: number;
  attempt: number;
  /** Where the agent put evidence or results, as paths into its outputs (e.g. `outputs.evidence`, `outputs.x-proof.criteria[0].status`). */
  keys: string[];
  /** sha256 of the canonical JSON of the ignored values (the values themselves are not copied). */
  digest: string;
}

export interface ProofEvidenceCollectedPayload {
  visit: number;
  attempt: number;
  planDigest: string;
  criterion: string;
  text: string;
  /** Null for a criterion without a proof method. */
  type: ProofType | null;
  status: CriterionStatus;
  /** Why it failed, or what a needs-human or unproven criterion means. */
  reason: string;
  /** `owner/name` of the repository, or null when the proof ran nothing. */
  repository: string | null;
  baseCommit: string | null;
  headCommit: string | null;
  runs: ProofRun[];
  files: EvidenceFile[];
  metric?: MetricResult;
  mutation?: MutationResult;
  /** The human proof's instructions. */
  instructions?: string;
}

export interface ProofTamperFlaggedPayload {
  visit: number;
  attempt: number;
  criterion: string;
  repository: string;
  /** A test file named in the criterion's proof. */
  file: string;
  /** The file existed on the base commit and the task modified or deleted it. */
  change: "modified" | "deleted";
  baseCommit: string;
  headCommit: string;
}
