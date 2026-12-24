/**
 * Whether a ticket was here before: the newest task of the same factory that carries the ticket's
 * key and ended as completed (docs/cli.md, `ofs run --ticket`). Said when a task is started and
 * never a reason to refuse one.
 */
import { taskDelivery, taskNothing } from "../deliver/state.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { emptyTaskSpend, foldTaskSpend } from "../numbers/spend.js";
import { storedTicket } from "./records.js";

/** The earlier task of a ticket, and where its work went as far as its log says. */
export interface EarlierTask {
  /** Its task id. */
  task: string;
  /** ISO time of its `task.completed`. */
  completedAt: string;
  pullRequest?: { number: number; url: string };
  /** The commit its landing recorded, or the one that held its work already. */
  commit?: string;
  /** All of it in one line, for a person. */
  text: string;
}

const READ = [
  "deliver.pull_request",
  "deliver.nothing",
  "output.accepted",
  "task.completed",
] as const;

function earlierTask(
  store: Store,
  { id, updatedAt }: TaskRecord,
  ticket: string,
): EarlierTask {
  const events = store.eventsOf(id, READ);
  const completedAt =
    events.findLast((event) => event.type === "task.completed")?.time ??
    new Date(updatedAt).toISOString();
  const delivery = taskDelivery(events);
  const spend = emptyTaskSpend(id);
  for (const event of events) foldTaskSpend(spend, event);
  const commit = spend.merged?.commit ?? taskNothing(events)?.commit;
  const where = [
    ...(delivery === undefined
      ? []
      : [`pull request #${delivery.number} ${delivery.url}`]),
    ...(commit === undefined ? [] : [`commit ${commit.slice(0, 12)}`]),
  ];
  const earlier: EarlierTask = {
    task: id,
    completedAt,
    text: `ticket ${ticket} was here before: task ${id} completed at ${completedAt}${where.length === 0 ? "" : ` (${where.join(", ")})`}`,
  };
  if (delivery !== undefined)
    earlier.pullRequest = { number: delivery.number, url: delivery.url };
  if (commit !== undefined) earlier.commit = commit;
  return earlier;
}

/** The newest completed task of this factory with this ticket; undefined when there is none. */
export function earlierWith(
  store: Store,
  ticket: string | undefined,
): EarlierTask | undefined {
  if (ticket === undefined) return undefined;
  const task = store
    .listTasks({ status: "completed" })
    .findLast(({ id }) => storedTicket(store, id) === ticket);
  return task === undefined ? undefined : earlierTask(store, task, ticket);
}
