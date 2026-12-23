import type { Json, TurnKind } from "../model/types.js";
import type { ArtifactPayloadMap } from "../deliver/artifact-types.js";
import type { DeliverPayloadMap } from "../deliver/types.js";
import type { StackPayloadMap, TaskOnto } from "../deliver/stack-types.js";
import type { Actor } from "./actor.js";
import type { WorkStoppedPayloadMap } from "./cancel-watch.js";
import type { HoldPayloadMap } from "./hold-types.js";
import type { TurnGuardPayloadMap } from "./turn-guard-types.js";
import type { DocumentPayloadMap } from "../documents/types.js";
import type { GateNotePayloadMap } from "./gate-note-types.js";
import type { FactorySourceRecord } from "./factory-source-types.js";
import type { PostReviewPayloadMap } from "../review/post-types.js";
import type { SessionConfigPayloadMap } from "./session-config-types.js";
import type { StepPayloadMap } from "./step-types.js";
import type { Position } from "./position.js";
import type {
  ProofAgentEvidenceIgnoredPayload,
  ProofEvidenceCollectedPayload,
  ProofPlanApprovedPayload,
  ProofPlanRecordedPayload,
  ProofTamperFlaggedPayload,
} from "../proof/types.js";
import type {
  PendingLimitEdge,
  VisitLimitEdgePayload,
} from "./visit-limit-types.js";
import type {
  BenchCheckPayload,
  CommandOutcome,
  DelegateRulePayload,
  EdgeChoice,
  EdgeOption,
  GateMode,
  ReviewIndependence,
  RiskTier,
  ScoreTarget,
  TaskCriteriaPayload,
  CriterionOp,
  TaskCriterion,
  TaskResolvedPayload,
  TextRef,
  TurnCutPayload,
  TurnTimesPayload,
  Usage,
  WorkspacePreparedPayload,
} from "./event-payloads.js";

// The pieces the payloads below are built from live next door, and every reader of the log takes
// them from here.
export * from "./event-payloads.js";

/**
 * The event log: one append-only log per factory, the source of truth of every run (`docs/events.md`).
 * Bump `EVENT_SCHEMA_VERSION` on any incompatible change and keep readers able to read older versions.
 */
export const EVENT_SCHEMA_VERSION = 1;

export type TaskStatusValue =
  | "queued"
  | "running"
  | "waiting_gate"
  /** A command stage asked to be run again later and the task waits for the due time. */
  | "waiting_retry"
  | "completed"
  | "failed"
  | "cancelled";

/** Every event type and its payload; these modules carry their own (see each of them). */
type ModulePayloads = HoldPayloadMap &
  WorkStoppedPayloadMap &
  DocumentPayloadMap &
  TurnGuardPayloadMap &
  DeliverPayloadMap &
  StackPayloadMap &
  ArtifactPayloadMap &
  PostReviewPayloadMap &
  SessionConfigPayloadMap &
  GateNotePayloadMap &
  StepPayloadMap;

export interface PayloadMap extends ModulePayloads {
  // --- task lifecycle ------------------------------------------------------
  /** `risk`: docs/review.md. `factoryDigest`: decision 256, absent before 0.2.3. */
  "task.created": TaskCriteriaPayload & {
    request: string;
    entryStage?: string;
    risk?: RiskTier;
    /** The ticket key of the task (`ofs run --ticket`, `start_task`): docs/delivery.md. */
    ticket?: string;
    /** The task's friendly name (`ofs run --name`, `start_task`): a label (`task-name.ts`). */
    name?: string;
    /**
     * The name of the task's branch, decided when it is created (`src/exec/task-branch.ts`):
     * `ofs/<key>-<task id>` with a ticket key, `ofs/<task id>` without. Absent in a log written
     * by a version before the one that records it (the published 0.2.5 included), and such a
     * task is on `ofs/<task id>` whenever its workspace is first prepared, key or no key (404).
     */
    branch?: string;
    /**
     * The reasoning level this task asked for, per role (`ofs run --effort`, `start_task`'s
     * `effort`): it replaces the role's configured `reasoningLevel` for this task only
     * (docs/cli.md, `src/exec/effort.ts`).
     */
    effort?: Record<string, string>;
    /**
     * The task this one was started on top of (`ofs run --onto`, `start_task`'s `onto`), with
     * that task's branch as its own log records it: docs/delivery.md.
     */
    onto?: TaskOnto;
    position: Position;
    factoryDigest?: string;
    /** Where the factory was read from (docs/execution.md, 414); absent before it was recorded. */
    factorySource?: FactorySourceRecord;
    /** The harness workers that name none run on, and how it was chosen (D-harness-detect-1). */
    harness?: { type: string; source: string; by?: string };
    /** Who started the task; `actor` on any event: who caused it (`actor.ts`), absent in old logs. */
    actor?: Actor;
  };
  "task.completed": { result: Json };
  "task.failed": { reason: string; step: string };
  /** `interactive`: whether the command ran in an interactive terminal (absent when not known). */
  "task.cancelled": {
    reason: string;
    by: string;
    channel: string;
    interactive?: boolean;
    actor?: Actor;
  };
  "task.retried": {
    by: string;
    channel: string;
    interactive?: boolean;
    previousFailure: string;
    note?: string;
    position: Position;
    actor?: Actor;
  };
  "task.resolved": TaskResolvedPayload;
  /** Reserved: a human changing the position or outputs by hand. Not written by this version. */
  "task.override": {
    by: string;
    channel: string;
    text: string;
    change: Json;
    actor?: Actor;
  };
  // --- runners (one `run` call that did work) -------------------------------
  /** `actor`: who started or resumed this run of the task. */
  "runner.started": {
    runner: string;
    takeover?: { previousRunner: string };
    actor?: Actor;
  };
  /** `actor`: who asked for the stop (`ofs stop`), when one ended this run before its task did. */
  "runner.stopped": { runner: string; status: TaskStatusValue; actor?: Actor };
  error: { during: string; message: string; cut?: TurnCutPayload };
  // --- graph -----------------------------------------------------------------
  "scope.entered": { scope: string };
  "scope.left": { scope: string; endedAt: string; result: Json };
  /** `atLimitGate`: the entry past `maxVisits` a person allowed at the `visit-limit` gate. */
  "visit.counted": { visit: number; maxVisits: number; atLimitGate?: boolean };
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
  "edge.chosen": EdgeChoice & {
    scope: string;
    from: string;
    to: string;
    options: EdgeOption[];
    /** The edge follows a human gate answer of `from` and sends work back to a stage already visited. */
    kickback: boolean;
    /** Gates of `from` answered by a human in this visit, as `<stage>/<gate>`. */
    afterGates?: string[];
    /** The edge was taken after the runtime's `visit-limit` gate, and the answer it was given. */
    atVisitLimit?: VisitLimitEdgePayload;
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
  } & TurnTimesPayload;
  "permission.decided": {
    tool: string;
    toolKind: string;
    command?: string;
    decision: "allowed" | "denied";
    /** When the policy answered (ISO 8601); the event's own `time` is when it was appended. */
    decidedAt?: string;
  };
  "output.rejected": { visit: number; attempt: number; reason: string };
  "output.accepted": { visit: number; attempt: number; outputs: Json };
  "check.ran": {
    /** Clean candidate at the start of a guarded delivery check. */
    checkedCommit?: string;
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
    /** Which run of this visit it is (1-based); absent for a stage without `x-ofs.run.retry`. */
    run?: number;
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
  /**
   * The run ended with a code mapped to `retry` and the task waits: the due time of the next
   * run, which a process that starts in the middle of the wait reads from here.
   */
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
    mode: GateMode;
    prompt: string;
    expectedOutputs: string;
    answers?: string[];
    /** `x-ofs.answeredBy` of the gate: `person` when no delegate may answer it. */
    answeredBy?: "person";
    /** What the worker presented: the stage's outputs (completion) or its question (requested). */
    presented: string;
    question?: string;
    /** `mode: limit`: the stage that reached its limit, the limit, and the edge that was held. */
    visitLimit?: PendingLimitEdge;
  };
  "gate.answered": {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    /** `human` for a person, `delegate` for a delegate of one (docs/cli.md). */
    by: string;
    channel: string;
    interactive?: boolean;
    /** The delegate that answered, when `by` is `delegate`. */
    delegate?: string;
    /** The rule of the machine config that allowed the delegate's answer, as declared. */
    rule?: DelegateRulePayload;
    /** `ofs answer --criteria`: the task's criteria from this answer on, in place of the earlier ones. */
    criteria?: TaskCriterion[];
    /** How `criteria` came from the list before, item by item; `criteria` wins where they disagree. */
    criteriaOps?: CriterionOp[];
    actor?: Actor;
  };
  /** A human answer that was refused (not one of `x-ofs.answers`, gate already answered, task closed). */
  "gate.answer_rejected": {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    by: string;
    channel: string;
    /** The delegate whose answer was refused, when `by` is `delegate`. */
    delegate?: string;
    /** `invalid-choice`, `empty-answer`, `already-answered` or `task-closed`. */
    reason: string;
    actor?: Actor;
  };
  "gate.resumed": {
    gateId: string;
    gate: string;
    mode: GateMode;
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
    actor?: Actor;
  };
  /** The judge gave no valid label within the bound; no score. */
  "score.failed": {
    scorer: string;
    slug: string;
    target: ScoreTarget;
    attempts: number;
    reason: string;
    actor?: Actor;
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
  /** The reasoning level the agent reported for a turn's session; absent: not reported (`turn-cost.ts`). */
  reasoning?: { level: string; source: "selected" | "default" };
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
