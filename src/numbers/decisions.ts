/**
 * The numbers of recorded decisions over a set of tasks (docs/ui.md, "Numbers";
 * `x-ofs.decisions`, docs/execution.md): how many a task's stages recorded, and how many of them
 * an answer at a gate named by id. Folded per task in `task-numbers.ts` from `output.accepted`
 * and `gate.answered`; summed here.
 */
import type { Intervention } from "./report.js";
import type { TaskNumbers } from "./task-numbers.js";

/** One number per count of `TaskNumbers.decisions`: the sum, the tasks behind it, and the mean per task. */
export interface DecisionNumbers {
  recorded: Intervention;
  named: Intervention;
}

/** The decision numbers of `tasks`: every task of them is in the mean, one that recorded none too. */
export function decisionNumbers(
  tasks: readonly TaskNumbers[],
): DecisionNumbers {
  const of = (key: "recorded" | "named"): Intervention => {
    const behind = tasks.filter((t) => t.decisions[key] > 0);
    const count = behind.reduce((sum, t) => sum + t.decisions[key], 0);
    return {
      count: { value: count, tasks: behind.map((t) => t.taskId).toSorted() },
      mean: tasks.length === 0 ? null : count / tasks.length,
    };
  };
  return { recorded: of("recorded"), named: of("named") };
}

/** The definitions of the decision numbers, as docs/ui.md holds them. */
export const DECISION_DEFINITIONS = {
  decisionsRecorded:
    "Decisions the request did not settle, as the task’s stages recorded them: the entries of outputs.decisions of every output.accepted marked decisions, summed over the tasks in the range; the mean is that sum divided by the tasks in the range, a task that recorded none included.",
  decisionsNamed:
    "Recorded decisions that a later gate.answered of the same task named by id (D1, D2, ...) in its text, each counted once however often it was named.",
} as const satisfies Record<string, string>;
