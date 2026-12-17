/**
 * Per-task facts folded from a task's events in log order: status and since when, the current
 * stage, visits per stage, rework, and the reported cost.
 */
import { addTurnCost, emptyCost, type CostSum } from './cost.js';

/** The fields of an event the numbers read. `OfsEvent` fits it; so does an event of an unknown type. */
export interface NumbersEvent {
  type: string;
  time: string;
  taskId?: string;
  stage?: string;
  payload?: unknown;
}

export const TASK_STATUSES = ['queued', 'running', 'waiting_gate', 'completed', 'failed', 'cancelled'] as const;
export type TaskStatusName = (typeof TASK_STATUSES)[number];

/** Event types that change a number of `TaskFacts`. Readers may fetch only these. */
export const FACT_EVENT_TYPES: readonly string[] = [
  'task.created',
  'step.committed',
  'task.cancelled',
  'task.retried',
  'stage.started',
  'visit.counted',
  'turn.completed',
];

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
  /** Time of the latest event folded. */
  lastEventAt?: string;
}

export function emptyFacts(taskId: string): TaskFacts {
  return { taskId, visits: {}, cost: emptyCost() };
}

const isStatus = (v: unknown): v is TaskStatusName => typeof v === 'string' && (TASK_STATUSES as readonly string[]).includes(v);

function field(payload: unknown, key: string): unknown {
  return typeof payload === 'object' && payload !== null ? (payload as Record<string, unknown>)[key] : undefined;
}

function setStatus(facts: TaskFacts, status: TaskStatusName, time: string): void {
  if (facts.status !== status) {
    facts.status = status;
    facts.statusSince = time;
  }
}

/** Folds one event into `facts` (mutates and returns it). Events must come in log order. */
export function foldTaskFacts(facts: TaskFacts, event: NumbersEvent): TaskFacts {
  facts.lastEventAt = event.time;
  switch (event.type) {
    case 'task.created':
      facts.createdAt = event.time;
      setStatus(facts, 'queued', event.time);
      break;
    case 'step.committed': {
      const status = field(event.payload, 'status');
      if (isStatus(status)) setStatus(facts, status, event.time);
      break;
    }
    case 'task.cancelled':
      setStatus(facts, 'cancelled', event.time);
      break;
    case 'task.retried':
      setStatus(facts, 'queued', event.time);
      break;
    case 'stage.started':
      if (event.stage !== undefined) facts.stage = event.stage;
      break;
    case 'visit.counted': {
      const visit = field(event.payload, 'visit');
      if (event.stage !== undefined && typeof visit === 'number') facts.visits[event.stage] = Math.max(facts.visits[event.stage] ?? 0, visit);
      break;
    }
    case 'turn.completed':
      addTurnCost(facts.cost, field(event.payload, 'usage'));
      break;
    default:
      break;
  }
  return facts;
}

/** The facts of one task from its events. */
export function taskFacts(taskId: string, events: readonly NumbersEvent[]): TaskFacts {
  const facts = emptyFacts(taskId);
  for (const e of events) foldTaskFacts(facts, e);
  return facts;
}

/** Rework: the visits of each stage above one, summed over the stages (a stage entered 3 times adds 2). */
export function reworkCount(facts: Pick<TaskFacts, 'visits'>): number {
  return Object.values(facts.visits).reduce((sum, v) => sum + Math.max(0, v - 1), 0);
}

/** Milliseconds since the current status was set, or undefined when the log has no status yet. */
export function timeInCurrentState(facts: Pick<TaskFacts, 'statusSince'>, now: number): number | undefined {
  if (facts.statusSince === undefined) return undefined;
  return Math.max(0, now - Date.parse(facts.statusSince));
}

/** Tasks per status; every status is present (0 when none). */
export function countByStatus(statuses: Iterable<string>): Record<TaskStatusName, number> {
  const out = Object.fromEntries(TASK_STATUSES.map((s) => [s, 0])) as Record<TaskStatusName, number>;
  for (const s of statuses) if (isStatus(s)) out[s] += 1;
  return out;
}
