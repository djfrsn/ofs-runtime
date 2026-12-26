/**
 * What the repository and the factory's own tasks say of queued work: a ticket that a commit of the
 * default branch names has landed, and one whose task was started and not cancelled has started.
 */
import type { Store } from "../exec/store.js";
import type { Queue } from "./model.js";
import { settle } from "./order.js";

export interface Facts {
  tickets: ReadonlySet<string>;
  pulls: ReadonlySet<number>;
  /** The task of the factory that does a ticket, or did it and has not landed. */
  begun: ReadonlyMap<string, string>;
}

/** The factory's tasks that carry a ticket and did not fail; the newest for each. */
export function begunIn(store: Store | undefined): Map<string, string> {
  const begun = new Map<string, string>();
  for (const { id, ticket, status } of store?.listTasks() ?? [])
    if (ticket !== undefined && status !== "failed" && status !== "cancelled")
      begun.set(ticket, id);
  return begun;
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

/** Gives each queued task the state the facts say it has; the keys of those that got another. */
export function observe(queue: Queue, facts: Facts): string[] {
  const found: string[] = [];
  for (const [key, task] of queue.tasks) {
    if (task.state !== "queued" && task.state !== "started") continue;
    const taskId = facts.begun.get(key) ?? null;
    const state = hasLanded(queue, facts, key)
      ? "landed"
      : taskId === null
        ? "queued"
        : "started";
    if (state === task.state && (taskId === null || taskId === task.taskId))
      continue;
    // One that landed keeps the task that did it.
    const by = state === "landed" ? (taskId ?? task.taskId) : taskId;
    queue.tasks.set(key, { ...task, state, taskId: by });
    found.push(key);
  }
  settle(queue);
  return found;
}
