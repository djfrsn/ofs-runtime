/**
 * What the repository, the factory's own tasks and this machine say of queued work: a ticket that a
 * commit of the default branch names has landed, and one whose task was started has started, until
 * that task fails or is cancelled.
 */
import type { Store } from "../exec/store.js";
import type { Queue, QueueTask } from "./model.js";
import { settle } from "./order.js";
import { followConfig } from "./slots.js";

/** A task of the factory that failed or was cancelled. */
interface Ended {
  id: string;
  state: "failed" | "cancelled";
}

/** What the factory's own tasks say of the tickets they carry. */
interface Tasks {
  /** The task of the factory that does a ticket, or did it and has not landed. */
  begun: ReadonlyMap<string, string>;
  /** The newest task of a ticket that failed or was cancelled. */
  ended: ReadonlyMap<string, Ended>;
}

export interface Facts extends Tasks {
  tickets: ReadonlySet<string>;
  pulls: ReadonlySet<number>;
  /** The slots the machine's config gives the factory, for one that has no number of its own. */
  slots: number;
  /** The name of this machine. */
  here: string;
}

/**
 * One that failed and was resolved is done all the same (`ofs resolve`). `except`: a task that is
 * being created and says nothing yet.
 */
export function tasksIn(store: Store | undefined, except?: string): Tasks {
  const begun = new Map<string, string>();
  const ended = new Map<string, Ended>();
  for (const { id, ticket, status, resolved } of store?.listTasks() ?? []) {
    if (ticket === undefined || id === except) continue;
    if (
      resolved === undefined &&
      (status === "failed" || status === "cancelled")
    )
      ended.set(ticket, { id, state: status });
    else begun.set(ticket, id);
  }
  return { begun, ended };
}

/** Whether what a key names has landed, whether it is in the queue or not. */
export function hasLanded(queue: Queue, facts: Facts, key: string): boolean {
  const task = queue.tasks.get(key);
  return (
    task?.state === "landed" ||
    facts.tickets.has(key) ||
    (task !== undefined &&
      task.pulls.length > 0 &&
      task.pulls.every((one) => facts.pulls.has(one)))
  );
}

/** What the facts say of a task that was queued. */
function found(
  queue: Queue,
  facts: Facts,
  key: string,
  task: QueueTask,
): Pick<QueueTask, "state" | "taskId"> {
  const by = facts.begun.get(key);
  // One that landed keeps the task that did it.
  if (hasLanded(queue, facts, key))
    return { state: "landed", taskId: by ?? task.taskId };
  if (by !== undefined) return { state: "started", taskId: by };
  const ended = facts.ended.get(key);
  return ended === undefined || ended.id === task.past
    ? { state: "queued", taskId: null }
    : { state: ended.state, taskId: ended.id };
}

const FOLLOWED: readonly QueueTask["state"][] = [
  "queued",
  "started",
  "failed",
  "cancelled",
];

/**
 * Gives each queued task the state the facts say it has, and the lanes their slots; the keys of the
 * tasks that got another state.
 */
export function observe(queue: Queue, facts: Facts): string[] {
  const changed: string[] = [];
  for (const [key, task] of queue.tasks) {
    if (!FOLLOWED.includes(task.state)) continue;
    const { state, taskId } = found(queue, facts, key, task);
    if (state === task.state && taskId === task.taskId) continue;
    // Once it was begun again, what ended before is no longer left out.
    const past = state === "started" ? null : task.past;
    queue.tasks.set(key, { ...task, state, taskId, past });
    changed.push(key);
  }
  followConfig(queue, facts.slots);
  settle(queue);
  return changed;
}
