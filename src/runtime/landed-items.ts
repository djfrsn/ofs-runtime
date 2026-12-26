/**
 * Which merged changes an automation with `x-ofs.poll.landed` has checked (docs/review.md, "An
 * agent that checks after the merge"): every one of high risk, and the same one in so many of the
 * others. It reads the factory's log only. The runner loads it for such a poll, and for no other.
 */
import { createHash } from "node:crypto";
import { earlierLandings, landedOf } from "../exec/landed.js";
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

/** The last round of a task that landed. */
interface LandedRound {
  round: number;
  /** When it began: a check that was asked for since is of its change. */
  begun: number;
  at: number;
}

/** The number of the last round that landed; undefined for a task that landed nothing. */
function lastLanded(store: Store, task: TaskRecord): number | undefined {
  if (landedOf(store, task) === undefined)
    return earlierLandings(store, task.id)?.round;
  return store.eventsOf(task.id, ["task.reopened"]).at(-1)?.payload.round ?? 1;
}

/**
 * The last round that landed, and when the log last said that it did: at the end of a completed
 * round, by a record made later, or, for one that failed or was cancelled after its change landed,
 * by the stage that landed it.
 */
function landedRound(store: Store, task: TaskRecord): LandedRound | undefined {
  const round = lastLanded(store, task);
  if (round === undefined) return undefined;
  let now = 1;
  let begun = 0;
  let at = 0;
  for (const e of store.eventsOf(task.id, [
    "output.accepted",
    "task.completed",
    "task.intervened",
    "task.reopened",
    "task.resolved",
  ])) {
    if (e.type === "task.reopened") now = e.payload.round;
    if (now !== round) continue;
    const time = Date.parse(e.time);
    if (e.type === "task.reopened") begun = time;
    else if (e.type === "task.intervened") {
      if (e.payload.kind === "merge") at = time;
    } else if (e.type === "output.accepted") {
      const { outputs } = e.payload;
      if (isObject(outputs) && outputs["result"] === "merged") at = time;
    } else at = time;
  }
  return { round, begun, at };
}

/**
 * The items of the poll, the change that landed first at the front: one for each task, for the last
 * of its rounds that landed. A change that has a check already, whoever asked for it, is none, and
 * neither is a check itself. What the last poll held (`waiting`) stays, however long it has waited
 * since.
 */
export function landedItems(
  store: Store,
  { oneIn, days }: Landed,
  waiting: PollRecord["waiting"] = {},
): PollItem[] {
  const checks = new Set<string>();
  /** When a check of each task was last asked for. */
  const asked = new Map<string, number>();
  for (const { taskId, time, payload } of store.factoryEventsOf(["qa.asked"])) {
    checks.add(taskId);
    const before = asked.get(payload.task) ?? 0;
    asked.set(payload.task, Math.max(before, Date.parse(time)));
  }
  const oldest = store.now() - days * DAY_MS;
  return store
    .listTasks()
    .filter(
      ({ id, status }) => TERMINAL_STATUSES.includes(status) && !checks.has(id),
    )
    .flatMap((task) => {
      const { id, request } = task;
      const landed = landedRound(store, task);
      if (landed === undefined) return [];
      const { round, begun, at } = landed;
      if ((asked.get(id) ?? -1) >= begun) return [];
      return [{ id, request, at, key: round === 1 ? id : `${id}#${round}` }];
    })
    .filter(({ key, at }) => at >= oldest || waiting[key] !== undefined)
    .filter(({ id }) => riskOf(store, id) === "high" || isSampled(id, oneIn))
    .toSorted((a, b) => a.at - b.at)
    .map(({ id, key, request, at }) => ({
      key,
      task: id,
      request,
      counted: { group: key, since: new Date(at).toISOString() },
    }));
}
