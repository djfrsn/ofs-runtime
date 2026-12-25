/**
 * The tasks an automation started (`Store.startedBy`): which are open, for `maxOpen`, and which
 * events they were started for, so that no event starts two (docs/improve.md, "Loops that start tasks").
 */
import { type Store, TERMINAL_STATUSES } from "../exec/store.js";
import type { PollTrigger } from "../load/poll.js";

/** The events a task of the automation was started for, whatever became of the task. */
export const evidenceUsed = (store: Store, automation: string): Set<string> =>
  new Set(
    store
      .startedBy(automation)
      .flatMap(({ trigger }) => trigger.evidence ?? []),
  );

/** How many tasks of the automation have not ended. */
export const openTasks = (store: Store, automation: string): number =>
  store
    .startedBy(automation)
    .filter(({ status }) => !TERMINAL_STATUSES.includes(status)).length;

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
  const other = store
    .startedBy(automation)
    .find(
      ({ id, trigger }) =>
        id !== created.taskId && trigger.evidence?.some((e) => mine.has(e)),
    );
  if (other !== undefined)
    throw new Error(`${other.id} was started for these events meanwhile`);
}
