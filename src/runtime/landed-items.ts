/**
 * Which merged changes an automation with `x-ofs.poll.landed` has checked (docs/review.md, "An
 * agent that checks after the merge"): every one of high risk, and the same one in so many of the
 * others. It reads the factory's log only. The runner loads it for such a poll, and for no other.
 */
import { createHash } from "node:crypto";
import { landedOf } from "../exec/landed.js";
import type { PollRecord } from "../exec/poll-types.js";
import {
  type Store,
  type TaskRecord,
  TERMINAL_STATUSES,
} from "../exec/store.js";
import { isObject } from "../load/json.js";
import type { Landed } from "../load/rules/watch.js";
import type { PollItem } from "./poll-items.js";

const DAY_MS = 86_400_000;

/** Whether the task is one of the one in `oneIn`: its id alone decides, so it always is or never. */
const isSampled = (taskId: string, oneIn: number): boolean =>
  createHash("sha256").update(taskId).digest().readUInt32BE(0) % oneIn === 0;

/** The tier of the task's last review, else the one it was declared with; undefined without either. */
function riskOf(store: Store, taskId: string): string | undefined {
  const last = store.eventsOf(taskId, ["risk.computed"]).at(-1);
  if (last !== undefined) return last.payload.tier;
  return store.eventsOf(taskId, ["task.created"])[0]?.payload.risk;
}

/**
 * When the log last said that the change landed: at the end of a completed task, by a record made
 * later, or, for a task that failed or was cancelled after its change landed, by the stage that
 * landed it.
 */
function landedAt(store: Store, taskId: string): number {
  const said = store
    .eventsOf(taskId, [
      "output.accepted",
      "task.completed",
      "task.resolved",
      "task.intervened",
    ])
    .findLast((e) => {
      if (e.type === "task.intervened") return e.payload.kind === "merge";
      if (e.type !== "output.accepted") return true;
      const { outputs } = e.payload;
      return isObject(outputs) && outputs["result"] === "merged";
    });
  return said === undefined ? 0 : Date.parse(said.time);
}

/**
 * The items of the poll, the change that landed first at the front: one for each, by its task's id.
 * A task that has a check already, whoever asked for it, is none, and neither is a check itself.
 * What the last poll held (`waiting`) stays, however long it has waited since.
 */
export function landedItems(
  store: Store,
  { oneIn, days }: Landed,
  waiting: PollRecord["waiting"] = {},
): PollItem[] {
  const checks = store.factoryEventsOf(["qa.asked"]);
  const done = new Set(
    checks.flatMap(({ taskId, payload }) => [taskId, payload.task]),
  );
  const oldest = store.now() - days * DAY_MS;
  const landed = (task: TaskRecord) =>
    TERMINAL_STATUSES.includes(task.status) &&
    !done.has(task.id) &&
    landedOf(store, task) !== undefined;
  return store
    .listTasks()
    .filter(landed)
    .map(({ id, request }) => ({ id, request, at: landedAt(store, id) }))
    .filter(({ id, at }) => at >= oldest || waiting[id] !== undefined)
    .filter(({ id }) => riskOf(store, id) === "high" || isSampled(id, oneIn))
    .toSorted((a, b) => a.at - b.at)
    .map(({ id, request, at }) => ({
      key: id,
      request,
      counted: { group: id, since: new Date(at).toISOString() },
    }));
}
