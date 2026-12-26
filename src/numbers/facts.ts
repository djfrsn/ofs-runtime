/**
 * Per-task facts folded from a task's events in log order: status and since when, the current
 * stage, visits per stage, how often it was sent back, the reported cost, and the task's ticket key.
 */
import {
  addTurnTime,
  emptyAgentTime,
  type AgentTime,
} from "../model/agent-time.js";
import { turnTimeOf } from "./agent-time.js";
import { addTurnCost, emptyCost, type CostSum } from "./cost.js";
import { fieldsOf, numberOf, takeName, textOf } from "./payload.js";
import {
  emptySendBacks,
  foldSendBack,
  SEND_BACK_EVENT_TYPES,
  type SendBacks,
} from "./sent-back.js";

/** The fields of an event the numbers read. `OfsEvent` fits it; so does an event of an unknown type. */
export interface NumbersEvent {
  /** Event id: a link to the event and a correction of a turn name it. */
  id?: string;
  type: string;
  time: string;
  taskId?: string;
  stage?: string;
  /** Who the event is about, when the log records it (the numbers split by these). */
  worker?: string;
  adapter?: string;
  model?: string;
  payload?: unknown;
}

export const TASK_STATUSES = [
  "queued",
  "running",
  "waiting_gate",
  "waiting_retry",
  "completed",
  "failed",
  "cancelled",
] as const;
export type TaskStatusName = (typeof TASK_STATUSES)[number];

/** The statuses a task does not leave on its own: it finished, one way or another. */
const TERMINAL_STATUSES = ["completed", "failed", "cancelled"] as const;
export type TerminalStatus = (typeof TERMINAL_STATUSES)[number];

export function isTerminalStatus(
  status: string | undefined,
): status is TerminalStatus {
  return TERMINAL_STATUSES.some((terminal) => terminal === status);
}

/** When the task finished, in ms, or undefined when it has not: the time of its last terminal event. */
export function terminalAt(t: {
  status?: TaskStatusName;
  statusSince?: string;
}): number | undefined {
  if (!isTerminalStatus(t.status) || t.statusSince === undefined)
    return undefined;
  const ms = Date.parse(t.statusSince);
  return Number.isNaN(ms) ? undefined : ms;
}

/** Event types that change a number of `TaskFacts`. Readers may fetch only these. */
export const FACT_EVENT_TYPES: readonly string[] = [
  "task.created",
  "task.renamed",
  "step.committed",
  "task.cancelled",
  "task.retried",
  "task.reopened",
  "stage.started",
  ...SEND_BACK_EVENT_TYPES,
  "turn.started",
  "turn.completed",
  "turn.limited",
  "autonomy.voted",
];

/**
 * A turn the runtime asked for and has not recorded the answer of: the task's **latest**
 * `turn.started`, unless a `turn.completed` or `turn.limited` for the same session key came after
 * it, or the `autonomy.voted` of a judge turn that failed and so has no `turn.completed`.
 *
 * Only the latest one can be running. A task's turns are asked one at a time — one runner holds
 * the task's lease; a scorer's judge turns run only on a task that has completed or failed, and
 * those of a gate's policy one after another in the step that opens the gate — so a
 * `turn.started` that a later `turn.started` follows is a turn that died with its process or (a
 * `gate` turn before its policy's judge) has returned, never one still in flight. Keeping such a
 * start (one per session key, say) would show a turn that answers nothing as running for the rest
 * of the task's life, which is exactly what this is meant to tell apart.
 *
 * It counts for nothing (not a turn, not a cost); it only says what is running now. A crash
 * leaves one behind until the turn is asked again, so a reader must also check that a runtime
 * process is alive.
 */
export interface OpenTurn {
  /** `stage`, `edge`, `gate` or `judge`, as `turn.completed` names them. */
  kind: string;
  sessionKey: string;
  attempt: number;
  visit?: number;
  /** Time of the `turn.started` event. */
  startedAt: string;
  stage?: string;
  worker?: string;
  adapter?: string;
  model?: string;
}

export interface TaskFacts {
  taskId: string;
  /**
   * The ticket key of the task, from `task.created` (`ofs run --ticket`): the slice of the plan
   * it is. Absent for a task started without one. It is no number: it is folded here so every
   * reader built on the index has it without a second read of the log.
   */
  ticket?: string;
  /** The friendly name of the task (`ofs run --name`, `ofs rename`), the newest; folded as the key is. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  /**
   * The automation that started the task, from `task.created`: its name and the key of the
   * item. Absent for a task a person or an agent started. It is no number: folded as the key is.
   */
  trigger?: {
    automation: string;
    key: string;
    /** Of an automation without a poll: its schedule started the task, or somebody asked. */
    cause?: "schedule" | "asked";
    /** The loop the automation said it was; absent for one that is none. */
    loop?: string;
  };
  /** Who started it, from `task.created`; absent in a log written before that was recorded. */
  startedBy?: { kind: string; name: string; via: string };
  createdAt?: string;
  /** Latest status in the log (`queued` after `task.created`). */
  status?: TaskStatusName;
  /** Time of the event that set the current status. */
  statusSince?: string;
  /** Stage of the latest `stage.started`. */
  stage?: string;
  /** Highest visit number per stage (`visit.counted`). */
  visits: Record<string, number>;
  /** How often the task was sent back, with the stages it was in (`sent-back.ts`). */
  sendBacks: SendBacks;
  /** Cost the agents reported, over every turn of the task (judge turns included). */
  cost: CostSum;
  /** How long those turns took. */
  agentTime: AgentTime;
  /** A turn asked whose answer the log does not hold yet; absent when no turn is in flight. */
  openTurn?: OpenTurn;
  /** Time of the latest event folded. */
  lastEventAt?: string;
}

export function emptyFacts(taskId: string): TaskFacts {
  return {
    taskId,
    visits: {},
    sendBacks: emptySendBacks(),
    cost: emptyCost(),
    agentTime: emptyAgentTime(),
  };
}

const isStatus = (v: unknown): v is TaskStatusName =>
  TASK_STATUSES.some((status) => status === v);

function setStatus(
  facts: TaskFacts,
  status: TaskStatusName,
  time: string,
): void {
  if (facts.status !== status) {
    facts.status = status;
    facts.statusSince = time;
  }
}

/** `task.created`: when, its ticket key, its name, what started it and who. */
function foldTaskCreated(facts: TaskFacts, event: NumbersEvent): void {
  facts.createdAt = event.time;
  const payload = fieldsOf(event.payload);
  const ticket = textOf(payload["ticket"]);
  if (ticket !== undefined) facts.ticket = ticket;
  takeName(facts, payload);
  const trigger = fieldsOf(payload["trigger"]);
  const automation = textOf(trigger["automation"]);
  const loop = textOf(trigger["loop"]);
  if (automation !== undefined) {
    facts.trigger = { automation, key: textOf(trigger["key"]) ?? "" };
    if (loop !== undefined) facts.trigger.loop = loop;
  }
  const cause = textOf(trigger["by"]);
  if (
    facts.trigger !== undefined &&
    (cause === "schedule" || cause === "asked")
  )
    facts.trigger.cause = cause;
  const actor = fieldsOf(payload["actor"]);
  const [kind, who, via] = [actor["kind"], actor["name"], actor["via"]].map(
    textOf,
  );
  if (kind !== undefined && who !== undefined && via !== undefined)
    facts.startedBy = { kind, name: who, via };
  setStatus(facts, "queued", event.time);
}

/** `visit.counted`: the highest visit number of the stage. */
function foldVisitCounted(facts: TaskFacts, event: NumbersEvent): void {
  const visit = numberOf(fieldsOf(event.payload)["visit"]);
  if (event.stage !== undefined && visit !== undefined)
    facts.visits[event.stage] = Math.max(facts.visits[event.stage] ?? 0, visit);
}

/** The turn a `turn.started` announces. */
function openTurnOf(event: NumbersEvent): OpenTurn {
  const payload = fieldsOf(event.payload);
  const visit = numberOf(payload["visit"]);
  const open: OpenTurn = {
    kind: textOf(payload["kind"]) ?? "stage",
    sessionKey: textOf(payload["sessionKey"]) ?? "",
    attempt: numberOf(payload["attempt"]) ?? 1,
    startedAt: event.time,
  };
  if (visit !== undefined) open.visit = visit;
  for (const key of ["stage", "worker", "adapter", "model"] as const) {
    if (event[key] !== undefined) open[key] = event[key];
  }
  return open;
}

/** The turn in flight ended: nothing is running on that conversation any more. */
function closeTurn(facts: TaskFacts, event: NumbersEvent): void {
  const { sessionKey } = fieldsOf(event.payload);
  if (facts.openTurn !== undefined && facts.openTurn.sessionKey === sessionKey)
    delete facts.openTurn;
}

/** Folds one event into `facts` (mutates and returns it). Events must come in log order. */
export function foldTaskFacts(
  facts: TaskFacts,
  event: NumbersEvent,
): TaskFacts {
  facts.lastEventAt = event.time;
  foldSendBack(facts.sendBacks, event);
  switch (event.type) {
    case "task.created":
      foldTaskCreated(facts, event);
      break;
    case "task.renamed":
      takeName(facts, event.payload);
      break;
    case "step.committed": {
      const status = fieldsOf(event.payload)["status"];
      if (isStatus(status)) setStatus(facts, status, event.time);
      break;
    }
    case "task.cancelled":
      setStatus(facts, "cancelled", event.time);
      break;
    case "task.retried":
    case "task.reopened":
      setStatus(facts, "queued", event.time);
      break;
    case "stage.started":
      if (event.stage !== undefined) facts.stage = event.stage;
      break;
    case "visit.counted":
      foldVisitCounted(facts, event);
      break;
    case "turn.started":
      // The latest announcement replaces any earlier one: an earlier turn without an answer is a
      // turn that died, because a task's turns are asked one at a time (see `OpenTurn`).
      facts.openTurn = openTurnOf(event);
      break;
    case "turn.completed":
      addTurnCost(facts.cost, fieldsOf(event.payload)["usage"]);
      addTurnTime(facts.agentTime, turnTimeOf(fieldsOf(event.payload)));
      closeTurn(facts, event);
      break;
    case "turn.limited":
    case "autonomy.voted":
      closeTurn(facts, event);
      break;
    default:
      break;
  }
  return facts;
}

/** The facts of one task from its events. */
export function taskFacts(
  taskId: string,
  events: readonly NumbersEvent[],
): TaskFacts {
  const facts = emptyFacts(taskId);
  for (const e of events) foldTaskFacts(facts, e);
  return facts;
}

/** Rework: how often the task was sent back (`sent-back.ts`), not how many stages it went through again. */
export function reworkCount(facts: Pick<TaskFacts, "sendBacks">): number {
  return facts.sendBacks.count;
}

/** Milliseconds since the current status was set, or undefined when the log has no status yet. */
export function timeInCurrentState(
  facts: Pick<TaskFacts, "statusSince">,
  now: number,
): number | undefined {
  if (facts.statusSince === undefined) return undefined;
  return Math.max(0, now - Date.parse(facts.statusSince));
}

/** Tasks per status; every status is present (0 when none). */
export function countByStatus(statuses: Iterable<string>) {
  // In the order of `TASK_STATUSES`; `satisfies` makes every status present.
  const out = {
    queued: 0,
    running: 0,
    waiting_gate: 0,
    waiting_retry: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  } satisfies Record<TaskStatusName, number>;
  for (const s of statuses) if (isStatus(s)) out[s] += 1;
  return out;
}
