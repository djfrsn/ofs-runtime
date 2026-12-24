/** Counts by name over a set of tasks: a stage, a check, a kind of act (docs/ui.md, "Numbers"). */
import type { Measure } from "./report.js";
import type { TaskNumbers } from "./task-numbers.js";

/** A number about one named thing: a stage, a check, a kind of act or a class of refused request. */
export interface NamedMeasure extends Measure {
  name: string;
}

/** Tasks whose named counts (checks, denials, stages) add up, keyed by name, most first. */
export function byName(
  tasks: readonly TaskNumbers[],
  pick: (t: TaskNumbers) => Record<string, number>,
): NamedMeasure[] {
  const counts = new Map<string, { value: number; tasks: Set<string> }>();
  for (const t of tasks) {
    for (const [name, n] of Object.entries(pick(t))) {
      if (n <= 0) continue;
      const entry = counts.get(name) ?? { value: 0, tasks: new Set<string>() };
      entry.value += n;
      entry.tasks.add(t.taskId);
      counts.set(name, entry);
    }
  }
  return [...counts.entries()]
    .map(
      ([name, entry]): NamedMeasure => ({
        name,
        value: entry.value,
        tasks: [...entry.tasks].toSorted(),
      }),
    )
    .toSorted(
      (a, b) => (b.value ?? 0) - (a.value ?? 0) || a.name.localeCompare(b.name),
    );
}
