/** Since when a task runs, and since when no runner is there to go on with it, from its own log. */
import type { Store, TaskRecord } from "../../../exec/store.js";
import type { TaskDetailView } from "../api-types.js";

const iso = (ms: number): string => new Date(ms).toISOString();

/** What says that a runner is at work: its own event can come after that of its first step. */
const AT_WORK = ["runner.started", "turn.started", "command.started"] as const;

/**
 * When the run of the task that holds now began: the first sign of a runner at work since it was
 * started, or since it was retried last. Nothing while there is none.
 */
export function runSinceOf(
  store: Store,
  taskId: string,
): Pick<TaskDetailView, "runSince"> {
  const events = store.eventsOf(taskId, ["task.retried", ...AT_WORK]);
  const retried = events.findLastIndex(({ type }) => type === "task.retried");
  const taken = events[retried + 1];
  return taken === undefined ? {} : { runSince: taken.time };
}

/**
 * The task as a person sees it: a retried task is `queued` in the store until its first step ends,
 * which can take as long as a turn, and it runs from the moment a runner is at work on it.
 */
export function asItRuns(store: Store, task: TaskRecord): TaskRecord {
  if (task.status !== "queued") return task;
  const lease = store.leaseOwner(task.id);
  if (lease === undefined || lease.expiresAt <= store.now()) return task;
  return runSinceOf(store, task.id).runSince === undefined
    ? task
    : { ...task, status: "running" };
}

/**
 * Since when nothing holds a task that was under way: its runner stopped, or was gone without a word
 * and its hold on the task ran out. Undefined where neither is recorded.
 */
export function leftSince(store: Store, taskId: string): string | undefined {
  const lease = store.leaseOwner(taskId);
  if (lease !== undefined) return iso(lease.expiresAt);
  const last = store
    .eventsOf(taskId, ["runner.started", "runner.stopped"])
    .at(-1);
  return last?.type === "runner.stopped" ? last.time : undefined;
}
