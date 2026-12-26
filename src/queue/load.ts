/**
 * What of a factory's queue could start and what runs, as the choice of the next one takes it
 * (`choose.ts`). The runner, a task that is run by hand and the reader of the queue all ask here, so
 * that they agree on whose turn it is.
 */
import type { Store } from "../exec/store.js";
import { type Unstarted, whyNot, type WhyNot } from "../runtime/why-not.js";
import { type LaneLoad, type Load } from "./choose.js";
import { type Facts, hasLanded, isHere, ticketOn } from "./facts.js";
import {
  type Lane,
  needsDetails,
  newLane,
  placeOf,
  type Queue,
  type QueueTask,
  RESERVED,
  type Reserved,
  UNPLANNED,
} from "./model.js";

/** What is known of the machine: which work of the factory has a slot, and which waits for one. */
export interface Machine {
  /** The ids of what holds a slot, a trial's as `<run>/…`. */
  running: readonly string[];
  /** The tasks that were started and wait for a slot, in the order they are to get one. */
  waiting: readonly string[];
  /** What a runner holds back of the queue, by the key. */
  held?: ((key: string) => WhyNot | undefined) | undefined;
}

/** The keys of `after` that keep a task waiting: a dropped one does not. */
export const waitsOf = (
  queue: Queue,
  facts: Facts,
  { after }: QueueTask,
): string[] =>
  after.filter(
    (key) =>
      queue.tasks.get(key)?.state !== "dropped" &&
      !hasLanded(queue, facts, key),
  );

/** What is paused of the queue, the lane and the task, the widest first. */
function pauseOf(
  { paused, stopped }: Queue,
  lane: Lane,
  task: QueueTask,
): Unstarted | undefined {
  if (paused)
    return {
      is: "paused",
      what: "queue",
      ...(stopped !== null && { stopped }),
    };
  if (lane.paused) return { is: "paused", what: "lane" };
  return task.paused ? { is: "paused", what: "task" } : undefined;
}

/** What the queue itself says against starting a task that has not begun. */
function ownReason(
  queue: Queue,
  facts: Facts,
  key: string,
  task: QueueTask,
): Unstarted | undefined {
  const { state, taskId, on } = task;
  const place = placeOf(queue, key);
  if (state === "failed" || state === "cancelled")
    return { is: "ended", as: state, taskId };
  if (state !== "queued" || place?.kind !== "lane") return { is: "aside" };
  const paused = pauseOf(queue, place.lane, task);
  if (paused !== undefined) return paused;
  if (task.byPerson) return { is: "person" };
  if (needsDetails(task)) return { is: "details" };
  if (on !== null && !isHere(task, facts))
    return { is: "machine", on, here: facts.here };
  const commit = ticketOn(facts, key, task);
  if (commit !== undefined) return { is: "ticket", commit };
  const keys = waitsOf(queue, facts, task);
  return keys.length === 0 ? undefined : { is: "after", keys };
}

/** Whether a task that has not begun can start, or why not. */
export const whyNotStart = (
  queue: Queue,
  facts: Facts,
  key: string,
  held?: Machine["held"],
): WhyNot => {
  const task = queue.tasks.get(key);
  const own: Unstarted | undefined =
    task === undefined ? { is: "aside" } : ownReason(queue, facts, key, task);
  return whyNot(undefined, key, {
    planned: { own },
    runner: () => held?.(key),
  });
};

/** Whether the queue has a say in what starts: else every task waits its turn as without one. */
export const isInUse = (queue: Queue): boolean =>
  RESERVED.some((name) => queue[name] > 0) ||
  queue.lanes.some(({ tasks }) =>
    tasks.some((key) => {
      const state = queue.tasks.get(key)?.state;
      return state === "queued" || state === "started";
    }),
  );

/** What kind of other work a task is; undefined for a task of the lanes. */
function kindOf(store: Store | undefined, id: string): Reserved | undefined {
  // The trial of a benchmark has the name of its run in front.
  if (id.includes("/")) return "benchmarks";
  const trigger = store?.getTask(id)?.trigger;
  if (trigger === undefined) return undefined;
  return trigger.urgent === true ? "repairs" : "automations";
}

const isUnplanned = ({ name }: Lane): boolean =>
  name?.toLowerCase() === UNPLANNED.toLowerCase();

/** The lanes, and one with no slots for what was started outside the queue where there is none. */
function lanesOf(queue: Queue): Lane[] {
  if (queue.lanes.some(isUnplanned)) return queue.lanes;
  return [...queue.lanes, newLane("unplanned", { name: UNPLANNED })];
}

const each = <T>(value: (kind: Reserved) => T) => ({
  benchmarks: value("benchmarks"),
  automations: value("automations"),
  repairs: value("repairs"),
});

export interface QueueLoad extends Load {
  lanes: QueueLane[];
  /** The ids of the other work that waits for a slot. */
  others: Record<Reserved, string[]>;
}

export interface QueueLane extends LaneLoad {
  /** The ids of its tasks that hold a slot. */
  runs: string[];
  /** Those of `ready` that were started and wait for a slot: they stand first. */
  started: string[];
}

/** `store` says which automation started a task; `since`, since when each lane is owed a slot. */
export function loadOf(
  queue: Queue,
  facts: Facts,
  store: Store | undefined,
  { running, waiting, held }: Machine,
): QueueLoad {
  const lanes = lanesOf(queue);
  const byTask = new Map<string, string>();
  for (const lane of queue.lanes)
    for (const key of lane.tasks) {
      const taskId = queue.tasks.get(key)?.taskId;
      if (taskId != null) byTask.set(taskId, lane.id);
    }
  const unplanned = lanes.find(isUnplanned)?.id;
  const inLane = (id: string, lane: Lane): boolean =>
    kindOf(store, id) === undefined &&
    (byTask.get(id) ?? unplanned) === lane.id;
  const since = store?.queue.owed();
  const of = (ids: readonly string[], kind: Reserved): string[] =>
    ids.filter((id) => kindOf(store, id) === kind);
  return {
    total: queue.total,
    reserved: each((kind) => queue[kind]),
    running: each((kind) => of(running, kind).length),
    ready: each((kind) => of(waiting, kind).length),
    others: each((kind) => of(waiting, kind)),
    lanes: lanes.map((lane) => {
      const { id, name, slots, tasks } = lane;
      const runs = running.filter((one) => inLane(one, lane));
      const started = waiting.filter((one) => inLane(one, lane));
      const queued = tasks.filter(
        (key) => whyNotStart(queue, facts, key, held).is === "ready",
      );
      return {
        id,
        name,
        slots,
        running: runs.length,
        runs,
        started,
        ready: [...started, ...queued],
        since: since?.get(id),
      };
    }),
  };
}
