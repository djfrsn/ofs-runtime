/** How often something happened, with the tasks behind it: what the numbers of the reviews are made of. */
import { terminalAt } from "./facts.js";
import type { TaskNumbers } from "./task-numbers.js";

/** How often something happened, and the tasks it happened in, sorted. */
export interface TaskCount {
  count: number;
  tasks: string[];
}

/** A value with the task it is of. */
export interface Of<T> {
  task: string;
  value: T;
}

export const countOf = (items: readonly Of<unknown>[]): TaskCount => ({
  count: items.length,
  tasks: [...new Set(items.map(({ task }) => task))].toSorted(),
});

/**
 * How many of `tasks` have finished, whatever the range: the number an empty range reports, so a
 * reader knows whether to widen it or to run something.
 */
export function finishedCount(tasks: Iterable<TaskNumbers>): number {
  let n = 0;
  for (const t of tasks) if (terminalAt(t) !== undefined) n += 1;
  return n;
}
