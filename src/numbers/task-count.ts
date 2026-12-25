/** How often something happened, with the tasks behind it: what the numbers of the reviews are made of. */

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
