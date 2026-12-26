import type { ArtifactPayloadMap } from "../deliver/artifact-types.js";
import type { DeliverPayloadMap } from "../deliver/types.js";
import type { StackPayloadMap } from "../deliver/stack-types.js";
import type { WorkStoppedPayloadMap } from "./cancel-watch.js";
import type {
  BenchRunPayloadMap,
  BenchTaskPayloadMap,
} from "./events/benchmark.js";
import type { CommandPayloadMap } from "./events/command.js";
import type { GatePayloadMap } from "./events/gate.js";
import type { GraphPayloadMap } from "./events/graph.js";
import type { MarkPayloadMap } from "./events/mark.js";
import type { MeasurePayloadMap } from "./events/measure.js";
import type { ProofPayloadMap } from "./events/proof.js";
import type { ReviewPayloadMap } from "./events/review.js";
import type { RunnerPayloadMap } from "./events/runner.js";
import type { BranchPayloadMap, TaskPayloadMap } from "./events/task.js";
import type { TurnPayloadMap } from "./events/turn.js";
import type { HoldPayloadMap } from "./hold-types.js";
import type { TurnGuardPayloadMap } from "./turn-guard-types.js";
import type { DocumentPayloadMap } from "../documents/types.js";
import type { GateNotePayloadMap } from "./gate-note-types.js";
import type { PostReviewPayloadMap } from "../review/post-types.js";
import type { SessionConfigPayloadMap } from "./session-config-types.js";
import type { StepPayloadMap } from "./step-types.js";
import type { TitlePayloadMap } from "./title-types.js";
import type { MessagePayloadMap } from "./events/message.js";
import type { AutonomyPayloadMap } from "../autonomy/types.js";
import type { WorkPayloadMap } from "./events/work.js";
import type { FindingsPayloadMap } from "./events/findings.js";
import type { ComplaintPayloadMap } from "./events/complaint.js";
import type { ImprovementPayloadMap } from "./events/improvement.js";
import type { QaPayloadMap } from "./events/qa.js";
import type { QueuePayloadMap } from "./events/queue.js";

// The pieces the payloads are built from live next door; every reader takes them from here.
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

/**
 * Every event type and its payload, joined from the modules of each area. A payload is written in
 * the module of its area, never here; two modules that give one type different payloads do not
 * compile.
 */
export interface PayloadMap
  extends TaskPayloadMap,
    BranchPayloadMap,
    RunnerPayloadMap,
    GraphPayloadMap,
    TurnPayloadMap,
    CommandPayloadMap,
    GatePayloadMap,
    MeasurePayloadMap,
    BenchRunPayloadMap,
    BenchTaskPayloadMap,
    ReviewPayloadMap,
    ProofPayloadMap,
    HoldPayloadMap,
    WorkStoppedPayloadMap,
    DocumentPayloadMap,
    TurnGuardPayloadMap,
    DeliverPayloadMap,
    StackPayloadMap,
    ArtifactPayloadMap,
    PostReviewPayloadMap,
    SessionConfigPayloadMap,
    GateNotePayloadMap,
    StepPayloadMap,
    TitlePayloadMap,
    MessagePayloadMap,
    AutonomyPayloadMap,
    WorkPayloadMap,
    FindingsPayloadMap,
    ComplaintPayloadMap,
    ImprovementPayloadMap,
    QaPayloadMap,
    QueuePayloadMap,
    MarkPayloadMap {}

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
