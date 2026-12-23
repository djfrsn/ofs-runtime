/**
 * The numbers of acceptance criteria over a set of tasks (docs/ui.md, "Numbers"): how many a
 * task is given, how often an answer at a gate changes them, and how many single criteria such
 * answers add, remove and change. Folded per task in `task-numbers.ts` from `task.created` and
 * `gate.answered` (`criteria`, `criteriaOps`); summed here.
 */
import type { Intervention } from "./report.js";
import type { TaskNumbers } from "./task-numbers.js";

/** One number per count of `TaskNumbers.criteria`: the sum, the tasks behind it, and the mean per task. */
export interface CriteriaNumbers {
  given: Intervention;
  inForce: Intervention;
  changingAnswers: Intervention;
  added: Intervention;
  removed: Intervention;
  changed: Intervention;
}

/** The criteria numbers of `tasks`: every task of them is in the mean, one with no criteria too. */
export function criteriaNumbers(
  tasks: readonly TaskNumbers[],
): CriteriaNumbers {
  const of = (key: keyof TaskNumbers["criteria"]): Intervention => {
    const behind = tasks.filter((t) => t.criteria[key] > 0);
    const count = behind.reduce((sum, t) => sum + t.criteria[key], 0);
    return {
      count: { value: count, tasks: behind.map((t) => t.taskId).toSorted() },
      mean: tasks.length === 0 ? null : count / tasks.length,
    };
  };
  return {
    given: of("given"),
    inForce: of("inForce"),
    changingAnswers: of("changingAnswers"),
    added: of("added"),
    removed: of("removed"),
    changed: of("changed"),
  };
}

/** The definitions of the criteria numbers, as docs/ui.md holds them. */
export const CRITERIA_DEFINITIONS = {
  criteriaGiven:
    "Acceptance criteria given with the request (the criteria of task.created), summed over the tasks in the range; the mean is that sum divided by the tasks in the range, a task given none included.",
  criteriaInForce:
    "Acceptance criteria in force when the task finished: those of the last gate.answered that carries criteria, else those given with the request.",
  criteriaChangingAnswers:
    "gate.answered events that carry criteria: answers at a gate that changed what the task is asked for.",
  criteriaAdded:
    "Single criteria such answers added (criteriaOps with op add). An answer in a log written before criteriaOps existed counts every criterion it carries as added.",
  criteriaRemoved:
    "Single criteria such answers removed (criteriaOps with op remove). An answer in a log written before criteriaOps existed counts every criterion in force before it as removed.",
  criteriaChanged:
    "Single criteria such answers gave a new text and left their id (criteriaOps with op change).",
} as const satisfies Record<string, string>;
