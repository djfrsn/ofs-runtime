/** One fix of a group of complaints at a time (docs/complaints.md, "Fixing a group"). Reads only. */
import { TERMINAL_STATUSES, type Store } from "./store.js";

/** Another task that fixes the same group as this one and has not ended; undefined for any other task. */
export function otherRunningFix(
  store: Store,
  taskId: string,
): { group: string; taskId: string } | undefined {
  const [own] = store.eventsOf(taskId, ["complaint.fix_started"]);
  if (own === undefined) return undefined;
  const { group } = own.payload;
  const other = store
    .factoryEventsOf(["complaint.fix_started"])
    .find((event) => {
      if (event.payload.group !== group || event.taskId === taskId)
        return false;
      const task = store.getTask(event.taskId);
      return task !== undefined && !TERMINAL_STATUSES.includes(task.status);
    });
  return other && { group, taskId: other.taskId };
}
