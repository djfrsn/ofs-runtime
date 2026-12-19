import type { Json } from "../model/types.js";
import type { OfsEvent, TaskStatusValue } from "./events.js";
import type { Position } from "./position.js";
import { resolutionOf, type TaskResolution } from "./resolution.js";

export interface GateState {
  id: string;
  stage: string;
  gate: string;
  mode: "requested" | "completion";
  status: "open" | "answered";
  choice?: string;
  text?: string;
  answeredBy?: string;
  /** The delegate that answered, when `answeredBy` is `delegate` (docs/cli.md). */
  delegate?: string;
  channel?: string;
}

/** The state of a task that the log determines. The store's tables are a cache of it. */
export interface TaskState {
  taskId: string;
  request: string;
  entryStage?: string;
  status: TaskStatusValue;
  failureReason?: string;
  result?: Json;
  /** When the next run of a waiting command stage is due (`x-ofs.run.retry`), in clock ms. */
  retryDueAt?: number;
  /** The resolution that stands: the last `task.resolved` with no `task.retried` after it. */
  resolved?: TaskResolution;
  position: Position;
  /** Visit counter per stage. */
  visits: Record<string, number>;
  /** Gates in the order they were opened. */
  gates: GateState[];
  /** Latest accepted outputs per leaf stage. */
  outputs: Record<string, { visit: number; outputs: Json }>;
}

/**
 * Rebuilds a task's state from its events alone (in log order). Throws if the log does not
 * start with `task.created`.
 */
export function rebuildTaskState(events: readonly OfsEvent[]): TaskState {
  const first = events[0];
  if (!first || first.type !== "task.created")
    throw new Error("a task log starts with task.created");
  const state: TaskState = {
    taskId: first.taskId,
    request: first.payload.request,
    status: "queued",
    position: first.payload.position,
    visits: {},
    gates: [],
    outputs: {},
  };
  if (first.payload.entryStage !== undefined)
    state.entryStage = first.payload.entryStage;
  const gates = new Map<string, GateState>();
  for (const event of events.slice(1)) {
    if (event.taskId !== state.taskId)
      throw new Error(`event ${event.id} belongs to another task`);
    applyEvent(state, gates, event);
  }
  return state;
}

/** The due time of a waiting command stage: set when a run is scheduled, gone when it starts. */
function applyRetryDue(state: TaskState, event: OfsEvent): void {
  if (event.type === "command.retry_scheduled")
    state.retryDueAt = Date.parse(event.payload.dueAt);
  else if (event.type === "command.started") delete state.retryDueAt;
}

/** One event of the task's log applied to its state; `gates` holds the gates by id. */
function applyEvent(
  state: TaskState,
  gates: Map<string, GateState>,
  event: OfsEvent,
): void {
  applyRetryDue(state, event);
  switch (event.type) {
    case "step.committed":
      state.status = event.payload.status;
      state.position = event.payload.position;
      break;
    // A task that reached an end, or was retried, waits for no run (`retryDueAt` goes with it).
    case "task.failed":
      state.failureReason = event.payload.reason;
      delete state.retryDueAt;
      break;
    case "task.completed":
      state.result = event.payload.result;
      delete state.retryDueAt;
      break;
    case "task.cancelled":
      state.status = "cancelled";
      state.failureReason = event.payload.reason;
      delete state.retryDueAt;
      break;
    // The end a person resolved is no longer the task's end, so the resolution goes with the
    // retry (`resolution.ts`, 335).
    case "task.retried":
      state.status = "queued";
      delete state.failureReason;
      delete state.retryDueAt;
      delete state.resolved;
      state.position = event.payload.position;
      break;
    case "task.resolved":
      state.resolved = resolutionOf(event);
      break;
    case "visit.counted":
      if (event.stage !== undefined)
        state.visits[event.stage] = event.payload.visit;
      break;
    case "output.accepted":
      if (event.stage !== undefined) {
        state.outputs[event.stage] = {
          visit: event.payload.visit,
          outputs: event.payload.outputs,
        };
      }
      break;
    case "gate.opened": {
      const gate: GateState = {
        id: event.payload.gateId,
        stage: event.stage ?? "",
        gate: event.payload.gate,
        mode: event.payload.mode,
        status: "open",
      };
      gates.set(gate.id, gate);
      state.gates.push(gate);
      break;
    }
    case "gate.answered":
      recordAnswer(gates, event);
      break;
    case "gate.reopened":
      reopen(gates, event.payload.gateId);
      break;
    default:
      break;
  }
}

/** Marks the answered gate (opened earlier in the log) with its answer. */
function recordAnswer(
  gates: Map<string, GateState>,
  event: Extract<OfsEvent, { type: "gate.answered" }>,
): void {
  const gate = gates.get(event.payload.gateId);
  if (!gate)
    throw new Error(
      `gate ${event.payload.gateId} answered before it was opened`,
    );
  gate.status = "answered";
  if (event.payload.choice !== undefined) gate.choice = event.payload.choice;
  if (event.payload.text !== undefined) gate.text = event.payload.text;
  gate.answeredBy = event.payload.by;
  if (event.payload.delegate !== undefined)
    gate.delegate = event.payload.delegate;
  gate.channel = event.payload.channel;
}

/** A gate the executor opened again (decision 254): open, with no answer. */
function reopen(gates: Map<string, GateState>, gateId: string): void {
  const gate = gates.get(gateId);
  if (!gate) throw new Error(`gate ${gateId} reopened before it was opened`);
  gate.status = "open";
  delete gate.choice;
  delete gate.text;
  delete gate.answeredBy;
  delete gate.delegate;
  delete gate.channel;
}
