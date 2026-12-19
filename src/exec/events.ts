import type { Json, TurnKind } from "../model/types.js";
import type { HoldPayloadMap } from "./hold-types.js";
import type { DocumentPayloadMap } from "../documents/types.js";
import type { Position } from "./position.js";
import type {
  ProofAgentEvidenceIgnoredPayload,
  ProofEvidenceCollectedPayload,
  ProofPlanApprovedPayload,
  ProofPlanRecordedPayload,
  ProofTamperFlaggedPayload,
} from "../proof/types.js";

/**
 * The event log: one append-only log per factory, the source of truth of every run.
 * Every type and payload is documented in `docs/events.md`. Bump `EVENT_SCHEMA_VERSION` on any
 * incompatible change and keep readers able to read older versions.
 */
export const EVENT_SCHEMA_VERSION = 1;

export type TaskStatusValue =
  | "queued"
  | "running"
  | "waiting_gate"
  | "completed"
  | "failed"
  | "cancelled";

/**
 * A piece of text kept by digest. Short texts are inline in `text`. Longer ones (and every check
 * output) are written to `factories/<id>/blobs/<sha256>`; `blob` is that path relative to the
 * factory folder and `excerpt` holds the head and tail.
 */
export interface TextRef {
  sha256: string;
  /** Size in bytes (UTF-8). */
  size: number;
  text?: string;
  blob?: string;
  excerpt?: { head: string; tail: string };
}

export interface EdgeOption {
  to: string;
  when?: string;
}

/**
 * The condition that chose an edge (`how: "output"`): the output key, the stage it was read
 * from, and the value seen. A value whose JSON text is longer than `MAX_LOGGED_VALUE`
 * characters is logged by digest and length instead.
 */
export interface EdgeConditionPayload {
  output: string;
  of: string;
  value?: Json;
  /** sha256 of the value's JSON text, for a value too long to log. */
  digest?: string;
  /** Length of that JSON text in characters. */
  length?: number;
}

/** Longest value an `edge.chosen` event holds as it is; a longer one goes in by digest. */
export const MAX_LOGGED_VALUE = 200;

interface Usage {
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}

/**
 * A turn the runtime cut (docs/harness.md): which limit cut it, that limit in seconds, and the
 * last thing the agent sent before it. A reader can tell a stalled turn from one that hit the
 * hard limit on wall time without reading the message.
 */
export interface TurnCutPayload {
  limit: "stall" | "max";
  limitSeconds: number;
  /** ISO time of the last activity; the turn's start when the agent sent nothing at all. */
  lastActivityAt: string;
  /** What it was, without its content (`tool call "npm test" (execute)`, `message text`, ...). */
  lastActivity?: string;
  /** The stage visit whose turn was cut; absent for a turn that belongs to no stage. */
  stage?: string;
  visit?: number;
}

/** What a score is about: one worker's turns, one stage, or the whole task. */
export interface ScoreTarget {
  kind: "worker" | "stage" | "task";
  /** The worker id or stage name; absent for `task`. */
  name?: string;
}

/** One code check of a benchmark task (`x-ofs.checks` on the task), run after the trial. */
interface BenchCheckPayload {
  name: string;
  command: string;
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  output: TextRef;
}

/** One git worktree of a task, as the runtime prepared it. */
export interface PreparedRepo {
  /** `owner/name` (with the forge when declared) of the repository. */
  repository: string;
  /** Folder of the worktree, relative to the task's workspace folder. */
  dir: string;
  branch: string;
  baseCommit: string;
}

export interface WorkspacePreparedPayload {
  /** The base of a workspace that is one git work tree; null for a plain folder or several repositories. */
  baseCommit: string | null;
  /** The task's git worktrees (empty for a plain folder or a provider that keeps no manifest). */
  repos: PreparedRepo[];
  /**
   * `prepare`: logged when the workspace was first prepared. `stage.started`: a task started by
   * an older version, whose base is taken from its first `stage.started` (decision 237).
   */
  from: "prepare" | "stage.started";
}

/**
 * How a command stage's command ended: the result its exit code maps to, a code the stage does
 * not list, the timeout, a shell that could not be started, or outputs that are not outputs.
 */
export type CommandOutcome =
  | "success"
  | "fail"
  | "unlisted"
  | "timeout"
  | "not-started"
  | "bad-outputs";

export type RiskTier = "low" | "medium" | "high";
export type ReviewIndependence =
  | "different-family"
  | "different-model"
  | "same-model-new-session";

/**
 * Every event type and its payload; the events that hold a task are in `HoldPayloadMap`, the
 * ones of a task's documents in `DocumentPayloadMap`.
 */
export interface PayloadMap extends HoldPayloadMap, DocumentPayloadMap {
  // --- task lifecycle ------------------------------------------------------
  /** `risk`: docs/review.md. `factoryDigest`: decision 256, absent before 0.2.3. */
  "task.created": {
    request: string;
    entryStage?: string;
    risk?: RiskTier;
    position: Position;
    factoryDigest?: string;
  };
  "task.completed": { result: Json };
  "task.failed": { reason: string; step: string };
  /** `interactive`: whether the command ran in an interactive terminal (absent when not known). */
  "task.cancelled": {
    reason: string;
    by: string;
    channel: string;
    interactive?: boolean;
  };
  "task.retried": {
    by: string;
    channel: string;
    interactive?: boolean;
    previousFailure: string;
    note?: string;
    position: Position;
  };
  /** Reserved: a human changing the position or outputs by hand. Not written by this version. */
  "task.override": { by: string; channel: string; text: string; change: Json };
  // --- runners (one `run` call that did work) -------------------------------
  "runner.started": { runner: string; takeover?: { previousRunner: string } };
  "runner.stopped": { runner: string; status: TaskStatusValue };
  error: { during: string; message: string; cut?: TurnCutPayload };
  // --- graph -----------------------------------------------------------------
  "scope.entered": { scope: string };
  "scope.left": { scope: string; endedAt: string; result: Json };
  "visit.counted": { visit: number; maxVisits: number };
  "visit.limit": { visit: number; maxVisits: number };
  "stage.started": {
    visit: number;
    kind: "leaf" | "scope";
    mode: "inline" | "child";
    session?: "worker" | "fresh";
    headCommit: string | null;
    baseCommit: string | null;
  };
  "stage.ended": { visit: number; headCommit: string | null };
  /**
   * The task's workspace and the commit each repository started from, logged once by the
   * runtime before the agent's first turn (decision 235). Every reader of "the change"
   * (proofs, the review diff, the risk tier, `stage.started`) takes the base from here.
   */
  "workspace.prepared": WorkspacePreparedPayload;
  /** The runtime committed the stage's uncommitted changes in one git worktree of the task. */
  "workspace.committed": {
    visit: number;
    /** `owner/name` (with the forge when declared) of the repository. */
    repository: string;
    /** Folder of the worktree, relative to the task's workspace. */
    dir: string;
    commit: string;
    /** Changed paths, at most 50; `pathCount` is the full number. */
    paths: string[];
    pathCount: number;
  };
  "edge.chosen": {
    scope: string;
    from: string;
    to: string;
    /** `code`: the only edge. `model`: the scope worker chose. `output`: a stage's output did. */
    how: "code" | "model" | "output";
    choice?: number;
    reason?: string;
    /** `how: output`: the condition that held, absent for the edge that carries none. */
    condition?: EdgeConditionPayload;
    options: EdgeOption[];
    /** The edge follows a human gate answer of `from` and sends work back to a stage already visited. */
    kickback: boolean;
    /** Gates of `from` answered by a human in this visit, as `<stage>/<gate>`. */
    afterGates?: string[];
  };
  "edge.rejected": {
    scope: string;
    from: string;
    attempt: number;
    reason: string;
    options: EdgeOption[];
  };
  // --- agent turns -------------------------------------------------------------
  "session.started": {
    sessionKey: string;
    sessionId: string | null;
    replayed: boolean;
  };
  "session.resumed": { sessionKey: string; sessionId: string | null };
  /**
   * The one event written before its step ends: appended in its own transaction right before the
   * runtime asks an agent for a turn, so a turn of twenty minutes is visible while it runs. The
   * worker, adapter and model are the envelope's, as in `turn.completed`. Information only:
   * nothing counts it, and a turn that was started and never completed is simply asked again.
   */
  "turn.started": {
    kind: TurnKind;
    sessionKey: string;
    attempt: number;
    visit?: number;
  };
  "turn.completed": {
    kind: TurnKind;
    sessionKey: string;
    attempt: number;
    visit?: number;
    gate?: string;
    afterGate?: string;
    prompt: TextRef;
    reply: TextRef;
    toolCalls: number;
    usage?: Usage;
    stopReason?: string;
  };
  "permission.decided": {
    tool: string;
    toolKind: string;
    command?: string;
    decision: "allowed" | "denied";
  };
  "output.rejected": { visit: number; attempt: number; reason: string };
  "output.accepted": { visit: number; attempt: number; outputs: Json };
  "check.ran": {
    visit: number;
    attempt: number;
    name: string;
    command: string;
    passed: boolean;
    exitCode: number | null;
    timedOut: boolean;
    durationMs: number;
    output: TextRef;
  };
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
    /** Why the stage failed; absent when `result` is `success`. */
    reason?: string;
  };
  // --- gates -------------------------------------------------------------------
  "gate.evaluated": {
    gate: string;
    open: boolean;
    how: "unconditional" | "openIf" | "model";
    command?: string;
    exitCode?: number | null;
    reason?: string;
  };
  "gate.rejected": { gate: string; attempt: number; reason: string };
  "gate.opened": {
    gateId: string;
    gate: string;
    mode: "requested" | "completion";
    prompt: string;
    expectedOutputs: string;
    answers?: string[];
    /** What the worker presented: the stage's outputs (completion) or its question (requested). */
    presented: string;
    question?: string;
  };
  "gate.answered": {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    by: string;
    channel: string;
    interactive?: boolean;
  };
  /** A human answer that was refused (not one of `x-ofs.answers`, gate already answered, task closed). */
  "gate.answer_rejected": {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    by: string;
    channel: string;
    /** `invalid-choice`, `empty-answer`, `already-answered` or `task-closed`. */
    reason: string;
  };
  "gate.resumed": {
    gateId: string;
    gate: string;
    mode: "requested" | "completion";
  };
  // --- measure: scorers and benchmarks (written after a task's run; never change task state) ---
  /** The judge answered with a label the scorer does not define, or no valid result; it is asked again. */
  "score.rejected": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    attempt: number;
    reason: string;
  };
  /** A scorer's verdict. `validated` is false until the scorer has a passing agreement record for this rubric. */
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
    /** sha256 of the rubric (Markdown body) and the labels. */
    rubricDigest: string;
    /** Judge turns it took (1 + re-asks). */
    attempts: number;
  };
  /** The judge gave no valid label within the bound; no score. */
  "score.failed": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    attempts: number;
    reason: string;
  };
  /** A benchmark task's code check (outcome), run in the trial workspace after the run. */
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
  };
  // --- review policy (docs/review.md) ------------------------------------------------
  /** The risk tier of a review stage's visit: the maximum of the mechanical, declared and model tiers. */
  "risk.computed": {
    visit: number;
    tier: RiskTier;
    mechanicalTier: RiskTier;
    declaredTier: string | null;
    modelTier: string | null;
    reasons: string[];
  };
  /** The reviewer chosen for a review stage's visit, and how independent it is of the author. */
  "review.assigned": {
    visit: number;
    role: string;
    adapter: string;
    model: string;
    reasoningLevel?: string;
    /** The worker whose stage produced the change under review. */
    author: string;
    authorAdapter: string;
    authorModel: string;
    independence: ReviewIndependence;
    escalated: boolean;
    escalationMissing: boolean;
  };
  /** Low risk: no reviewer turn; the stage completes with a synthetic result. */
  "review.skipped": { visit: number; tier: RiskTier; reason: string };
  // --- proof (docs/proof.md): plans, approvals and evidence the runtime collected ---
  "proof.plan.recorded": ProofPlanRecordedPayload;
  "proof.plan.approved": ProofPlanApprovedPayload;
  "proof.agent_evidence.ignored": ProofAgentEvidenceIgnoredPayload;
  "proof.evidence.collected": ProofEvidenceCollectedPayload;
  "proof.tamper.flagged": ProofTamperFlaggedPayload;
  // --- checkpoint ----------------------------------------------------------------
  /** Closes every executor step: the task's status and position after the step. */
  "step.committed": {
    step: string;
    status: TaskStatusValue;
    position: Position;
  };
}

export type EventType = keyof PayloadMap;

/** Who and where an event is about. */
export interface EventContext {
  /** `<task>/root` for the root run; `<task>/<stage>@<visit>` for a child run. */
  runId: string;
  stage?: string;
  worker?: string;
  /** `worker.harness.type` */
  adapter?: string;
  model?: string;
}

interface Envelope<T extends EventType> extends EventContext {
  schemaVersion: typeof EVENT_SCHEMA_VERSION;
  /** Unique event id, e.g. `e-k3m9qa2b7c`. */
  id: string;
  /** Position in the factory's log (1-based, increasing, shared by every task of the factory). */
  seq: number;
  /** ISO 8601, from the store's clock. */
  time: string;
  factoryId: string;
  taskId: string;
  type: T;
  payload: PayloadMap[T];
}

export type OfsEvent = { [T in EventType]: Envelope<T> }[EventType];

/** An event as the executor hands it to the store; the store fills the envelope. */
export type NewEvent = {
  [T in EventType]: {
    type: T;
    payload: PayloadMap[T];
    context?: Partial<EventContext>;
  };
}[EventType];

export function newEvent<T extends EventType>(
  type: T,
  payload: PayloadMap[T],
  context?: Partial<EventContext>,
): NewEvent {
  return (context ? { type, payload, context } : { type, payload }) as NewEvent;
}

/** The event of one type, with its own payload. */
export type EventOf<T extends EventType> = Extract<OfsEvent, { type: T }>;
