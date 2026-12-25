/**
 * The tasks an automation started, as the event log has them: which are open, for `maxOpen`, and
 * which events they were started for, so that no event starts two (docs/improve.md, "Loops that start tasks").
 */
import type { OfsEvent } from "../exec/events.js";
import { type Store, TERMINAL_STATUSES } from "../exec/store.js";
import type { PollTrigger } from "../load/poll.js";

/** Each task of the automation with the events that are its evidence; none for another item's. */
function tasksOf(
  store: Store,
  automation: string,
): Array<{ taskId: string; evidence: readonly string[] }> {
  return store.rawEvents({ types: ["task.created"] }).flatMap((row) => {
    const event: OfsEvent = JSON.parse(row.body);
    if (event.type !== "task.created") return [];
    const { trigger } = event.payload;
    return trigger?.automation === automation
      ? [{ taskId: event.taskId, evidence: trigger.evidence ?? [] }]
      : [];
  });
}

/** The events a task of the automation was started for, whatever became of the task. */
export const evidenceUsed = (store: Store, automation: string): Set<string> =>
  new Set(tasksOf(store, automation).flatMap(({ evidence }) => evidence));

/** How many tasks of the automation have not ended. */
export const openTasks = (store: Store, automation: string): number =>
  tasksOf(store, automation).filter(({ taskId }) => {
    const task = store.getTask(taskId);
    return task !== undefined && !TERMINAL_STATUSES.includes(task.status);
  }).length;

/**
 * Throws when the task just created is one too many or stands on events of another. Called in the
 * transaction that creates it: the poll looked before, and a second runner may have looked too.
 */
export function refuseTwice(
  store: Store,
  { automation, maxOpen }: Pick<PollTrigger, "automation" | "maxOpen">,
  created: { taskId: string; evidence: readonly string[] | undefined },
): void {
  if (maxOpen !== undefined && openTasks(store, automation) > maxOpen)
    throw new Error(
      `${automation} already has ${maxOpen} open task${maxOpen === 1 ? "" : "s"} (maxOpen)`,
    );
  if (created.evidence === undefined) return;
  const mine = new Set(created.evidence);
  const other = tasksOf(store, automation).find(
    ({ taskId, evidence }) =>
      taskId !== created.taskId && evidence.some((id) => mine.has(id)),
  );
  if (other !== undefined)
    throw new Error(`${other.taskId} was started for these events meanwhile`);
}
