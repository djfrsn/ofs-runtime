/** How long completed tasks took: what the median and the percentiles of a range are made of. */
import { terminalAt, type TaskNumbers } from "./task-numbers.js";

/** Milliseconds from `task.created` to the completing event, for each completed task whose log says both. */
export function completionTimes(
  tasks: readonly Pick<
    TaskNumbers,
    "taskId" | "createdAt" | "status" | "statusSince"
  >[],
): { taskId: string; ms: number }[] {
  return tasks.flatMap((t) => {
    const end = terminalAt(t);
    const start = Date.parse(t.createdAt ?? "");
    if (t.status !== "completed" || end === undefined || Number.isNaN(start))
      return [];
    return [{ taskId: t.taskId, ms: Math.max(0, end - start) }];
  });
}
