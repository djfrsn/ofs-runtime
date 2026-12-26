/** How long completed tasks took: what the median and the percentiles of a range are made of. */
import { terminalAt } from "./facts.js";
import type { TaskNumbers } from "./task-numbers.js";

/**
 * Milliseconds from `task.created` to the completing event, less the time the task stood finished
 * between its rounds, for each completed task whose log says both.
 */
export function completionTimes(
  tasks: readonly Pick<
    TaskNumbers,
    "taskId" | "createdAt" | "status" | "statusSince" | "awayMs"
  >[],
): { taskId: string; ms: number }[] {
  return tasks.flatMap((t) => {
    const end = terminalAt(t);
    const start = Date.parse(t.createdAt ?? "");
    if (t.status !== "completed" || end === undefined || Number.isNaN(start))
      return [];
    const ms = end - start - (t.awayMs ?? 0);
    return [{ taskId: t.taskId, ms: Math.max(0, ms) }];
  });
}
