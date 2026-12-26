/**
 * The queue as everybody reads it, in one answer: `ofs queue list --json` and
 * `GET /api/factory/<id>/queue` give the same. It is worked out from the store and from what landed
 * and began, and writes nothing.
 */
import type { Store } from "../exec/store.js";
import { usedOf } from "./choose.js";
import { newsOf } from "./drafts.js";
import { type Facts, hasLanded, observe } from "./facts.js";
import {
  type LaneRuns,
  laneRuns,
  type MachineView,
  type NextFree,
  nextFreeOf,
  NO_MACHINE,
} from "./lane-views.js";
import { loadOf, type QueueLoad, whyNotStart } from "./load.js";
import {
  type Draft,
  fieldsOf,
  needsDetails,
  type Place,
  placeOf,
  type Queue,
  queueOf,
  type QueueTask,
  type Reserved,
  taskSlots,
} from "./model.js";
import { checkAgain, timesOf } from "./rests.js";
import { editingNow } from "./write.js";

interface WaitView {
  key: string;
  /** Absent for a key that names no task here. */
  title?: string;
  landed: boolean;
  /** It was decided against, so nothing waits for it. */
  dropped?: true;
}

export type QueueTaskView = Omit<QueueTask, "removed" | "isNew" | "was"> & {
  key: string;
  /** Absent for one that ended and stands in no lane. */
  place?:
    | { lane: string; at: number }
    | { pool: true; at: number }
    | { backlog: true; at: number }
    | { draft: string; at: number };
  /** Each key of `after`, with whether it has landed. */
  waitsFor: WaitView[];
  needsDetails: boolean;
  /**
   * It stands in a lane, has its details, waits for nothing, is for this machine, and is not paused
   * by itself, with its lane or with the queue. A runner starts it when it is its turn.
   */
  canStart: boolean;
  /** Why the runner leaves it alone for a while, such as that it could not be started. */
  held?: string;
  /** It does not start because its own ticket is on its branch already; it may wait for others too. */
  ticketLanded?: true;
  /** What its details rest on changed since they were saved: each reason in a line. */
  checkAgain?: string[];
  /** Since its draft was last marked as seen, or since it was queued. */
  news?: "new" | "changed" | "removed";
  removed?: true;
  /** What each changed field said before. */
  was?: QueueTask["was"];
  /** An agent is writing it. */
  editing?: true;
  editedAt?: string;
};

interface QueueLaneView extends LaneRuns {
  name: string;
  slots: number;
  paused: boolean;
  tasks: string[];
}

export interface QueueDraftView {
  id: string;
  name: string;
  about: string | null;
  tasks: string[];
  /** Its tasks by their feature, in their order. */
  groups: { feature: string | null; tasks: string[] }[];
  /** How many tasks are news since it was last marked as seen. */
  news: { new: number; changed: number; removed: number };
  /** An agent is editing it. */
  editing: boolean;
  editedAt?: string;
}

export interface QueueView {
  /** What a write names as the state it rests on. */
  version: number;
  paused: boolean;
  /** Why the runner paused it by itself, until it is resumed. */
  stopped?: string;
  slots: {
    total: number;
    tasks: number;
    benchmarks: number;
    automations: number;
    repairs: number;
    /** The factory's number is its own; else it follows the machine's config. */
    own: boolean;
    /** The slots in use, and those of them that other work has. */
    used: number;
    running: Record<Reserved, number>;
  };
  /** Who gets the next slot that frees; `null`: nothing is ready. */
  nextFree: NextFree | null;
  lanes: QueueLaneView[];
  /** The queue while it has no lanes. */
  pool?: Omit<QueueLaneView, "name" | "paused">;
  /** The tasks that were started outside the queue, while no lane has that name and there are some. */
  unplanned?: Omit<QueueLaneView, "paused" | "tasks">;
  backlog: string[];
  drafts: QueueDraftView[];
  tasks: QueueTaskView[];
}

/** The queue of a store with what the facts say of it; nothing is written. */
export function readQueue(store: Store | undefined, facts: Facts): Queue {
  const queue = queueOf(fieldsOf(store?.queue.fields() ?? []), facts.slots);
  observe(queue, facts);
  return queue;
}

function spotOf(
  queue: Queue,
  place: Place,
  key: string,
): NonNullable<QueueTaskView["place"]> {
  if (place.kind === "draft")
    return { draft: place.draft.name, at: place.draft.tasks.indexOf(key) };
  if (place.kind === "lane") {
    const at = place.lane.tasks.indexOf(key);
    const { name } = place.lane;
    return name === null ? { pool: true, at } : { lane: name, at };
  }
  return { backlog: true, at: queue.backlog.indexOf(key) };
}

function waitsOf(queue: Queue, facts: Facts, task: QueueTask): WaitView[] {
  return task.after.map((key) => {
    const needed = queue.tasks.get(key);
    const wait: WaitView = { key, landed: hasLanded(queue, facts, key) };
    if (needed !== undefined) wait.title = needed.title;
    if (needed?.state === "dropped") wait.dropped = true;
    return wait;
  });
}

function draftView(
  queue: Queue,
  draft: Draft,
): Omit<QueueDraftView, "editing"> {
  const groups: QueueDraftView["groups"] = [];
  const news = { new: 0, changed: 0, removed: 0 };
  for (const key of draft.tasks) {
    const task = queue.tasks.get(key);
    if (task === undefined) continue;
    const { feature } = task;
    const group = groups.find((one) => one.feature === feature);
    if (group === undefined) groups.push({ feature, tasks: [key] });
    else group.tasks.push(key);
    const isNews = newsOf(task);
    if (isNews !== null) news[isNews] += 1;
  }
  const { id, name, about, tasks } = draft;
  return { id, name, about, tasks, groups, news };
}

export function queueView(
  store: Store | undefined,
  facts: Facts,
  machine: MachineView = NO_MACHINE,
): QueueView {
  // One state of the store for all of its reads.
  return store === undefined
    ? viewOf(store, facts, machine)
    : store.snapshot(() => viewOf(store, facts, machine));
}

/** The lanes with what they run. Tasks outside the queue have one of their own, where there are some. */
function lanesView(
  queue: Queue,
  facts: Facts,
  load: QueueLoad,
  machine: MachineView,
): Pick<QueueView, "lanes" | "pool" | "unplanned"> {
  const view: ReturnType<typeof lanesView> = { lanes: [] };
  for (const of of load.lanes) {
    const lane = queue.lanes.find(({ id }) => id === of.id);
    const { tasks = [], paused = false } = lane ?? {};
    const runs = laneRuns({ queue, facts, load }, of, { tasks }, machine);
    const { name, slots } = of;
    if (name === null) view.pool = { slots, tasks, ...runs };
    else if (lane !== undefined)
      view.lanes.push({ name, slots, paused, tasks, ...runs });
    else if (runs.running.length > 0 || runs.next !== null)
      view.unplanned = { name, slots, ...runs };
  }
  return view;
}

function viewOf(
  store: Store | undefined,
  facts: Facts,
  machine: MachineView,
): QueueView {
  const queue = readQueue(store, facts);
  const load = loadOf(queue, facts, store, machine);
  const editing = store === undefined ? [] : editingNow(store);
  const editedAt = new Map<string, number>();
  const rows = store?.queue.fields() ?? [];
  const told = timesOf(rows);
  for (const { thing, at } of rows)
    editedAt.set(thing, Math.max(at, editedAt.get(thing) ?? 0));

  const taskView = ([key, task]: [string, QueueTask]): QueueTaskView => {
    const { removed, isNew: _, was, ...rest } = task;
    const place = placeOf(queue, key);
    const waitsFor = waitsOf(queue, facts, task);
    const why = whyNotStart(queue, facts, key).is;
    const view: QueueTaskView = {
      key,
      ...rest,
      waitsFor,
      needsDetails: needsDetails(task),
      canStart: why === "ready",
    };
    if (why === "ticket") view.ticketLanded = true;
    const held = view.canStart ? machine.held?.(key) : undefined;
    if (held?.is === "held" && held.text !== undefined) view.held = held.text;
    if (place !== undefined) view.place = spotOf(queue, place, key);
    const again = checkAgain(queue, facts, told, key);
    if (again.length > 0) view.checkAgain = again;
    const news = newsOf(task);
    if (news !== null) view.news = news;
    if (removed !== null) view.removed = true;
    if (Object.keys(was).length > 0) view.was = was;
    if (editing.some((one) => one.task === key)) view.editing = true;
    const at = editedAt.get(`task:${key}`);
    if (at !== undefined) view.editedAt = new Date(at).toISOString();
    return view;
  };

  const tasks = [...queue.tasks].map(taskView);
  const { total, benchmarks, automations, repairs } = queue;
  const view: QueueView = {
    version: store?.queue.version() ?? 0,
    paused: queue.paused,
    slots: {
      total,
      tasks: taskSlots(queue),
      benchmarks,
      automations,
      repairs,
      own: queue.own,
      used: usedOf(load),
      running: load.running,
    },
    nextFree: nextFreeOf(load),
    ...lanesView(queue, facts, load, machine),
    backlog: queue.backlog,
    drafts: queue.drafts
      .filter(({ committed }) => committed === null)
      .map((draft) => {
        const times = [
          `draft:${draft.id}`,
          ...draft.tasks.map((key) => `task:${key}`),
        ].flatMap((thing) => editedAt.get(thing) ?? []);
        return {
          ...draftView(queue, draft),
          editing: editing.some((one) => one.draft === draft.id),
          editedAt: new Date(Math.max(...times)).toISOString(),
        };
      }),
    tasks,
  };
  if (queue.stopped !== null) view.stopped = queue.stopped;
  return view;
}
