/**
 * Why a task does not run now: the one place that says so. `ofs run`, `ofs resume` and the start
 * loop decide by it what to start, and `ofs show` prints what it says (`runner-holds.ts`).
 */
import { factoryState } from "../exec/factory-digest.js";
import {
  endOwes,
  FINALLY_LOG_TYPES,
  type FinallyStep,
} from "../exec/finally-steps.js";
import { leaseHeld } from "../exec/lease.js";
import { waitLeft } from "../exec/limit-wait.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../exec/store.js";

/** A runner leaves the task alone: why, and until when. Either is absent when there is none to give. */
export interface Hold {
  is: "held";
  text?: string;
  /** Clock ms. */
  until?: number;
}

/** That a task can run now, or why it does not. */
export type WhyNot =
  | { is: "ready" }
  /** It ended and owes no step of its end, or there is no such task. */
  | { is: "finished" }
  /** A gate is open. */
  | { is: "gate" }
  /** The next run of its command stage is due then, or its agent's usage limit is over (clock ms). */
  | { is: "time"; until: number }
  /** A runner has it. */
  | { is: "running" }
  /** Every slot it could take is taken. */
  | { is: "slot" }
  | Hold;

interface Asked {
  /** The `x-ofs.finally` steps the task's end may owe; asked only of a task that ended. */
  steps?: () => readonly FinallyStep[];
  /** What a runner knows beside the store, asked only of a task that nothing else keeps. */
  runner?: () => WhyNot | undefined;
}

/**
 * Whether a task that ended still owes `x-ofs.finally` steps of that end (the crash rule,
 * docs/execution.md): to run, or to record as not run when the factory's files changed. The log
 * names those, so `steps` may be empty by then.
 */
function owesSteps(
  store: Store,
  taskId: string,
  steps: readonly FinallyStep[],
): boolean {
  // `ofs start` asks it of a finished task until it owes nothing (`Store.settleEnds`), so it
  // reads the few event types that decide it and not the task's whole log.
  // A task with no factory digest in its log ended before digests: it owes no step. One with
  // a digest may owe them; the run decides, under the factory's files as they are then.
  return (
    endOwes(store.eventsOf(taskId, FINALLY_LOG_TYPES), steps) &&
    factoryState(store, taskId).digest !== undefined
  );
}

/** What the task itself says keeps it, whoever would run it. */
function ownReason(
  store: Store,
  task: TaskRecord,
  steps: Asked["steps"],
): WhyNot | undefined {
  const { id, status } = task;
  if (TERMINAL_STATUSES.includes(status))
    return owesSteps(store, id, steps?.() ?? [])
      ? undefined
      : { is: "finished" };
  if (
    status === "waiting_gate" &&
    store.listGates({ taskId: id, status: "open" }).length > 0
  )
    return { is: "gate" };
  const left = waitLeft(store, task);
  return left === undefined
    ? undefined
    : { is: "time", until: store.now() + left };
}

/** Ready, or why the task does not run now: its own reason first, then the runner that has it. */
export function whyNot(
  store: Store,
  taskId: string,
  { steps, runner }: Asked = {},
): WhyNot {
  const task = store.getTask(taskId);
  if (!task) return { is: "finished" };
  const own = ownReason(store, task, steps);
  if (own !== undefined) return own;
  if (leaseHeld(store, taskId)) return { is: "running" };
  return runner?.() ?? { is: "ready" };
}
