import type { Json } from "../model/types.js";
import { noteActor } from "./actor.js";
import type {
  EventOf,
  GateMode,
  OfsEvent,
  TaskStatusValue,
  TaskTrigger,
} from "./events.js";
import type { FactorySourceRecord } from "./factory-source-types.js";
import type { GateNote } from "./gate-note-types.js";
import { PAUSE_EVENTS, pauseOf, type TaskPause } from "./pause-record.js";
import type { Position } from "./position.js";
import { resolutionOf, type TaskResolution } from "./resolution.js";
import { withoutOutputs } from "./rounds.js";

export interface GateState {
  id: string;
  stage: string;
  gate: string;
  mode: GateMode;
  status: "open" | "answered";
  choice?: string;
  text?: string;
  answeredBy?: string;
  /** The delegate that answered, when `answeredBy` is `delegate` (docs/cli.md). */
  delegate?: string;
  channel?: string;
  /**
   * The note that stands on the gate after these events (`ofs gate note`, `391`): who is
   * looking at it and what they are doing. No row of the state store holds one, so there is
   * nothing of it for `ofs verify` to compare; the replay carries it because a log that notes a
   * gate it never opened, or one that was answered, is a log this runtime cannot have written,
   * and the replay is where that is found.
   */
  note?: GateNote;
}

/** The state of a task that the log determines. The store's tables are a cache of it. */
export interface TaskState {
  taskId: string;
  request: string;
  ticket?: string | undefined;
  /** The name it was started with, or the one of its last `task.renamed`. */
  name?: string | undefined;
  /** The name was made from the request, and nobody has given another since. */
  standIn?: true | undefined;
  trigger?: TaskTrigger | undefined;
  factorySource?: FactorySourceRecord | undefined;
  entryStage?: string;
  status: TaskStatusValue;
  failureReason?: string;
  result?: Json;
  /** When the next run of a waiting command stage is due (`x-ofs.run.retry`), in clock ms. */
  retryDueAt?: number;
  /** The resolution that stands: the last `task.resolved` with no `task.retried` after it. */
  resolved?: TaskResolution;
  /** The pause that stands: the last `task.paused` with no `task.resumed` and no end after it. */
  paused?: TaskPause;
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
    ticket: first.payload.ticket,
    name: first.payload.name,
    standIn: first.payload.nameFrom === "derived" ? true : undefined,
    trigger: first.payload.trigger,
    factorySource: first.payload.factorySource,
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

/** The task goes on from the position the event gives it, and is at no end any more. */
function leaveEnd(
  state: TaskState,
  { payload }: EventOf<"task.retried" | "task.reopened">,
): void {
  state.status = "queued";
  delete state.failureReason;
  delete state.retryDueAt;
  delete state.resolved;
  state.position = payload.position;
}

function applyPause(state: TaskState, event: OfsEvent): void {
  if (PAUSE_EVENTS.has(event.type)) delete state.paused;
  if (event.type === "task.paused") state.paused = pauseOf(event);
}

/** One event of the task's log applied to its state; `gates` holds the gates by id. */
function applyEvent(
  state: TaskState,
  gates: Map<string, GateState>,
  event: OfsEvent,
): void {
  applyRetryDue(state, event);
  applyPause(state, event);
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
      leaveEnd(state, event);
      break;
    case "task.reopened":
      leaveEnd(state, event);
      delete state.result;
      for (const stage of withoutOutputs(event.payload))
        delete state.outputs[stage];
      break;
    case "task.resolved":
      state.resolved = resolutionOf(event);
      break;
    case "task.renamed":
      state.name = event.payload.name;
      state.standIn = undefined;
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
    default:
      applyGateEvent(state, gates, event);
      break;
  }
}

/**
 * The events of one gate: it opened, it was answered, the executor opened it again (decision 254),
 * and the note on it was written or withdrawn (`ofs gate note`). Each one but the first names a
 * gate the log must already have opened, which is where a log that cannot be replayed is found.
 */
function applyGateEvent(
  state: TaskState,
  gates: Map<string, GateState>,
  event: OfsEvent,
): void {
  switch (event.type) {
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
    case "gate.noted":
      recordNote(gates, event);
      break;
    case "gate.note_cleared":
      delete notedGate(gates, event.payload.gateId, "withdrawn").note;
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
  // The answer ends the note for every reader (`391`).
  delete gate.note;
}

/** The gate a note event is about, or the error that says the log cannot be replayed. */
function notedGate(
  gates: Map<string, GateState>,
  gateId: string,
  what: string,
): GateState {
  const gate = gates.get(gateId);
  if (!gate)
    throw new Error(`the note of gate ${gateId} was ${what} before it opened`);
  if (gate.status === "answered")
    throw new Error(
      `the note of gate ${gateId} was ${what} after it was answered`,
    );
  return gate;
}

/**
 * The note a gate carries from here on (`ofs gate note`): the newest one replaces the one before
 * it, and only an open gate takes one, which is what this replay checks.
 */
function recordNote(
  gates: Map<string, GateState>,
  event: Extract<OfsEvent, { type: "gate.noted" }>,
): void {
  const gate = notedGate(gates, event.payload.gateId, "written");
  const note: GateNote = {
    by: event.payload.by,
    text: event.payload.text,
    at: event.time,
  };
  if (event.payload.delegate !== undefined)
    note.delegate = event.payload.delegate;
  noteActor(note, event.payload.actor);
  gate.note = note;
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
