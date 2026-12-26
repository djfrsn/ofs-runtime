/**
 * The queue as everybody reads it, in one answer: `ofs queue list --json` and
 * `GET /api/factory/<id>/queue` give the same. It is worked out from the store and from what landed
 * and began, and writes nothing.
 */
import type { Store } from "../exec/store.js";
import { newsOf } from "./drafts.js";
import { type Facts, hasLanded, observe } from "./facts.js";
import {
  type Draft,
  fieldsOf,
  needsDetails,
  type Place,
  placeOf,
  type Queue,
  queueOf,
  type QueueTask,
  taskSlots,
} from "./model.js";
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
   * It stands in a lane, has its details, waits for nothing, and is not paused by itself, with its
   * lane or with the queue.
   */
  canStart: boolean;
  /** Since its draft was last marked as seen, or since it was queued. */
  news?: "new" | "changed" | "removed";
  removed?: true;
  /** What each changed field said before. */
  was?: QueueTask["was"];
  /** An agent is writing it. */
  editing?: true;
  editedAt?: string;
};

interface QueueLaneView {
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
  slots: {
    total: number;
    tasks: number;
    benchmarks: number;
    automations: number;
    repairs: number;
  };
  lanes: QueueLaneView[];
  /** The queue while it has no lanes. */
  pool?: Omit<QueueLaneView, "name" | "paused">;
  backlog: string[];
  drafts: QueueDraftView[];
  tasks: QueueTaskView[];
}

/** The queue of a store with what the facts say of it; nothing is written. */
function readQueue(store: Store | undefined, facts: Facts): Queue {
  const queue = queueOf(fieldsOf(store?.queue.fields() ?? []));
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

function canStart(
  queue: Queue,
  task: QueueTask,
  place: Place | undefined,
  waitsFor: readonly WaitView[],
): boolean {
  if (task.state !== "queued" || place?.kind !== "lane") return false;
  if (queue.paused || place.lane.paused || task.paused) return false;
  return (
    !needsDetails(task) &&
    !task.byPerson &&
    waitsFor.every(({ landed, dropped }) => landed || dropped === true)
  );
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

export function queueView(store: Store | undefined, facts: Facts): QueueView {
  // One state of the store for all of its reads.
  return store === undefined
    ? viewOf(store, facts)
    : store.snapshot(() => viewOf(store, facts));
}

function viewOf(store: Store | undefined, facts: Facts): QueueView {
  const queue = readQueue(store, facts);
  const editing = store === undefined ? [] : editingNow(store);
  const editedAt = new Map<string, number>();
  for (const { thing, at } of store?.queue.fields() ?? [])
    editedAt.set(thing, Math.max(at, editedAt.get(thing) ?? 0));

  const taskView = ([key, task]: [string, QueueTask]): QueueTaskView => {
    const { removed, isNew: _, was, ...rest } = task;
    const place = placeOf(queue, key);
    const waitsFor = waitsOf(queue, facts, task);
    const view: QueueTaskView = {
      key,
      ...rest,
      waitsFor,
      needsDetails: needsDetails(task),
      canStart: canStart(queue, task, place, waitsFor),
    };
    if (place !== undefined) view.place = spotOf(queue, place, key);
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
    slots: { total, tasks: taskSlots(queue), benchmarks, automations, repairs },
    lanes: queue.lanes.flatMap(({ name, slots, paused, tasks: keys }) =>
      name === null ? [] : [{ name, slots, paused, tasks: keys }],
    ),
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
  const pool = queue.lanes.find(({ name }) => name === null);
  if (pool !== undefined) view.pool = { slots: pool.slots, tasks: pool.tasks };
  return view;
}
