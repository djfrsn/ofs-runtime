/**
 * Per-task facts folded from a task's events in log order: status and since when, the current
 * stage, visits per stage, rework, and the reported cost.
 */
import { addTurnCost, emptyCost, type CostSum } from "./cost.js";

/** The fields of an event the numbers read. `OfsEvent` fits it; so does an event of an unknown type. */
export interface NumbersEvent {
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
  "completed",
  "failed",
  "cancelled",
] as const;
export type TaskStatusName = (typeof TASK_STATUSES)[number];

/** The statuses a task does not leave on its own: it finished, one way or another. */
export const TERMINAL_STATUSES = ["completed", "failed", "cancelled"] as const;
export type TerminalStatus = (typeof TERMINAL_STATUSES)[number];

export function isTerminalStatus(
  status: string | undefined,
): status is TerminalStatus {
  return (
    status !== undefined &&
    (TERMINAL_STATUSES as readonly string[]).includes(status)
  );
}

/** Event types that change a number of `TaskFacts`. Readers may fetch only these. */
export const FACT_EVENT_TYPES: readonly string[] = [
  "task.created",
  "step.committed",
  "task.cancelled",
  "task.retried",
  "stage.started",
  "visit.counted",
  "turn.started",
  "turn.completed",
];

/**
 * A turn the runtime asked for and has not recorded the answer of: the task's **latest**
 * `turn.started`, unless a `turn.completed` for the same session key came after it.
 *
 * Only the latest one can be running. A task's turns are asked one at a time — one runner holds
 * the task's lease, and judge turns run only on a task that has completed or failed — so a
 * `turn.started` that a later `turn.started` follows is a turn that died with its process, never
 * one still in flight. Keeping such a start (one per session key, say) would show a turn that
 * answers nothing as running for the rest of the task's life, which is exactly what this is
 * meant to tell apart.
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
  createdAt?: string;
  /** Latest status in the log (`queued` after `task.created`). */
  status?: TaskStatusName;
  /** Time of the event that set the current status. */
  statusSince?: string;
  /** Stage of the latest `stage.started`. */
  stage?: string;
  /** Highest visit number per stage (`visit.counted`). */
  visits: Record<string, number>;
  /** Cost the agents reported, over every turn of the task (judge turns included). */
  cost: CostSum;
  /** A turn asked whose answer the log does not hold yet; absent when no turn is in flight. */
  openTurn?: OpenTurn;
  /** Time of the latest event folded. */
  lastEventAt?: string;
}

export function emptyFacts(taskId: string): TaskFacts {
  return { taskId, visits: {}, cost: emptyCost() };
}

const isStatus = (v: unknown): v is TaskStatusName =>
  typeof v === "string" && (TASK_STATUSES as readonly string[]).includes(v);

function field(payload: unknown, key: string): unknown {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}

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

/** Folds one event into `facts` (mutates and returns it). Events must come in log order. */
export function foldTaskFacts(
  facts: TaskFacts,
  event: NumbersEvent,
): TaskFacts {
  facts.lastEventAt = event.time;
  switch (event.type) {
    case "task.created":
      facts.createdAt = event.time;
      setStatus(facts, "queued", event.time);
      break;
    case "step.committed": {
      const status = field(event.payload, "status");
      if (isStatus(status)) setStatus(facts, status, event.time);
      break;
    }
    case "task.cancelled":
      setStatus(facts, "cancelled", event.time);
      break;
    case "task.retried":
      setStatus(facts, "queued", event.time);
      break;
    case "stage.started":
      if (event.stage !== undefined) facts.stage = event.stage;
      break;
    case "visit.counted": {
      const visit = field(event.payload, "visit");
      if (event.stage !== undefined && typeof visit === "number")
        facts.visits[event.stage] = Math.max(
          facts.visits[event.stage] ?? 0,
          visit,
        );
      break;
    }
    case "turn.started": {
      const sessionKey = field(event.payload, "sessionKey");
      const kind = field(event.payload, "kind");
      const attempt = field(event.payload, "attempt");
      const visit = field(event.payload, "visit");
      const open: OpenTurn = {
        kind: typeof kind === "string" ? kind : "stage",
        sessionKey: typeof sessionKey === "string" ? sessionKey : "",
        attempt: typeof attempt === "number" ? attempt : 1,
        startedAt: event.time,
      };
      if (typeof visit === "number") open.visit = visit;
      for (const key of ["stage", "worker", "adapter", "model"] as const) {
        if (event[key] !== undefined) open[key] = event[key];
      }
      // The latest announcement replaces any earlier one: an earlier turn without an answer is a
      // turn that died, because a task's turns are asked one at a time (see `OpenTurn`).
      facts.openTurn = open;
      break;
    }
    case "turn.completed":
      addTurnCost(facts.cost, field(event.payload, "usage"));
      // The answer to the turn in flight: nothing is running on that conversation any more.
      if (
        facts.openTurn !== undefined &&
        facts.openTurn.sessionKey === field(event.payload, "sessionKey")
      )
        delete facts.openTurn;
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

/** Rework: the visits of each stage above one, summed over the stages (a stage entered 3 times adds 2). */
export function reworkCount(facts: Pick<TaskFacts, "visits">): number {
  return Object.values(facts.visits).reduce(
    (sum, v) => sum + Math.max(0, v - 1),
    0,
  );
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
export function countByStatus(
  statuses: Iterable<string>,
): Record<TaskStatusName, number> {
  const out = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0])) as Record<
    TaskStatusName,
    number
  >;
  for (const s of statuses) if (isStatus(s)) out[s] += 1;
  return out;
}
