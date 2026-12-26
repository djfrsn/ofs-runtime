/**
 * The counts of a factory's card, counted as the Tasks page lists its tasks (`tabOf` in
 * `app/src/pages/tasks/model.ts`), so that a count and the list its link leads to agree.
 */
import { limitWaitOf, limitWords } from "../../../exec/limit-wait.js";
import type { Store, TaskRecord } from "../../../exec/store.js";
import { inRange, type TimeRange } from "../../../numbers/index.js";
import { taskHolds } from "../../../runtime/records.js";
import type { FactoryIndex } from "../index-cache.js";
import { type Moment, waitOf, withoutRunner } from "./doing.js";
import type { ListedCounts } from "./overview-counts-types.js";
import { stepInRow } from "./step-ins.js";

/** Of a factory that was never run. */
export const NONE_LISTED: ListedCounts = {
  waiting: [],
  answered: [],
  running: [],
  paused: [],
  retrying: [],
  limits: [],
  queued: 0,
  blocked: 0,
  held: 0,
  failed: 0,
};

/** The failed and cancelled tasks a person landed: the page lists them as finished. */
export function landedByHand(
  store: Store,
  index: FactoryIndex,
): ReadonlySet<string> {
  const byHand = (task: TaskRecord) =>
    stepInRow(task, index.stepIns.get(task.id), index.nearMatches.get(task.id))
      .finishedByHand !== undefined;
  return new Set(
    (["failed", "cancelled"] as const)
      .flatMap((status) => store.listTasks({ status }))
      .filter(byHand)
      .map(({ id }) => id),
  );
}

export function listedCounts(
  store: Store,
  tasks: {
    /** Those with a gate that is open. */
    readonly atOpenGate: ReadonlySet<string>;
    /** Those of them whose gate opens only when a worker asks for a decision. */
    readonly blocked: ReadonlySet<string>;
    /** Those something held at some time: no other is asked whether it is held now. */
    readonly everHeld: Iterable<string>;
    readonly byHand: ReadonlySet<string>;
  },
  /** What happens now, by which a task under way runs or waits. */
  asked: {
    readonly index: FactoryIndex;
    readonly moment: Moment;
    readonly now: number;
  },
): ListedCounts {
  const held = new Set(
    [...tasks.everHeld].filter((id) => {
      const task = store.getTask(id);
      return task !== undefined && taskHolds(store, task).length > 0;
    }),
  );
  const tasksOf = (status: TaskRecord["status"]) =>
    store.listTasks({ status }).filter(({ id }) => !held.has(id));
  const idsOf = (status: TaskRecord["status"]) =>
    tasksOf(status).map(({ id }) => id);
  const atGate = idsOf("waiting_gate");
  const underWay = [...tasksOf("running"), ...tasksOf("waiting_retry")].map(
    (task) => ({
      id: task.id,
      is:
        task.status === "running" &&
        withoutRunner({ store, task, moment: asked.moment })
          ? "paused"
          : (waitOf({ store, task, ...asked }) ?? "running"),
    }),
  );
  const those = (state: (typeof underWay)[number]["is"]) =>
    underWay.filter(({ is }) => is === state).map(({ id }) => id);
  const limits = store
    .listTasks({ status: "waiting_retry" })
    .flatMap((task) => limitWaitOf(store, task) ?? [])
    .map((limited) => limitWords(store, limited));
  return {
    waiting: [
      ...atGate.filter(
        (id) => tasks.atOpenGate.has(id) && !tasks.blocked.has(id),
      ),
      ...those("person"),
    ],
    answered: atGate.filter((id) => !tasks.atOpenGate.has(id)),
    running: those("running"),
    paused: those("paused"),
    retrying: those("step"),
    limits: [...new Set(limits)],
    queued: idsOf("queued").length,
    blocked: atGate.filter((id) => tasks.blocked.has(id)).length,
    held: held.size,
    failed: store
      .listTasks({ status: "failed" })
      .filter(({ id }) => !tasks.byHand.has(id)).length,
  };
}

/** Tasks the page lists as finished whose end is in the range: the first of its list by that time. */
export function completedIn(
  index: FactoryIndex,
  range: TimeRange,
  byHand: ReadonlySet<string>,
): number {
  let completed = 0;
  for (const { taskId, status, statusSince } of index.facts.values())
    if (
      (status === "completed" || byHand.has(taskId)) &&
      statusSince !== undefined &&
      inRange(Date.parse(statusSince), range)
    )
      completed += 1;
  return completed;
}
