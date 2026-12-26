/** What can be done with the tasks of a queue, one function for each act (`write.ts` keeps what they do). */
import { isDeepStrictEqual } from "node:util";
import { ticketKeyProblem } from "../deliver/tracker.js";
import type { QueueEditing } from "../exec/queue-record.js";
import {
  BACKLOG,
  CONTENT,
  type Content,
  DETAILS,
  type Draft,
  isWaiting,
  type Lane,
  newTask,
  type Place,
  placeOf,
  placesOf,
  placeWords,
  type Queue,
  QueueError,
  type QueueTask,
  samePlace,
  setTasks,
  type SomeContent,
  tasksIn,
} from "./model.js";
import { move } from "./order.js";

/** Who writes, as far as an act asks. */
export interface Writer {
  /** An agent's session: its changes of a draft are news to a person. */
  session: string | undefined;
  /** The sessions that write a draft at this moment. */
  editing: readonly QueueEditing[];
  /** Clock ms of the write. */
  now: number;
}

/** What an act did. */
export interface Done {
  summary: string;
  /** The tasks that moved without being named. */
  moved?: string[];
  /** The draft that was written, and the task in it. */
  draft?: Draft;
  task?: string;
  /** The task whose details were saved, or read again and left as they are (`rests.ts`). */
  saved?: string;
  /** What a person should know and that stopped nothing. */
  notes?: string[];
  /** The waiting tasks of the lane that was written, in their order. */
  order?: string[];
}

export const listed = (keys: readonly string[]): string => keys.join(", ");
export const tasksText = (count: number): string =>
  `${count} ${count === 1 ? "task" : "tasks"}`;
const along = (moved: readonly string[]): string =>
  moved.length === 0 ? "" : `, with ${listed(moved)}`;

export function taskNamed(queue: Queue, key: string): QueueTask {
  const task = queue.tasks.get(key);
  if (task === undefined)
    throw new QueueError(`no task ${key} is in the queue or in a draft`);
  return task;
}

/** The draft of that name or id: an open one before a committed one. */
function draftNamed(queue: Queue, name: string): Draft {
  const named = queue.drafts.filter(
    (one) => one.id === name || one.name === name,
  );
  const draft =
    named.find(({ committed }) => committed === null) ?? named.at(-1);
  if (draft === undefined) throw new QueueError(`no draft ${name}`);
  return draft;
}

/** The draft, when it can still be written. */
export function openDraft(queue: Queue, name: string): Draft {
  const draft = draftNamed(queue, name);
  if (draft.committed !== null)
    throw new QueueError(
      `the draft ${draft.name} was committed and is closed: its tasks are queued as ${listed(draft.committed)}; change those`,
    );
  return draft;
}

const waitingIn = (queue: Queue, keys: readonly string[]): string[] =>
  keys.filter((key) => {
    const task = queue.tasks.get(key);
    return task !== undefined && isWaiting(task);
  });

export const orderIn = (queue: Queue, place: Place): string[] =>
  waitingIn(queue, tasksIn(queue, place));

export function laneNamed(queue: Queue, name: string): Lane {
  const lane = queue.lanes.find(
    (one) => one.name?.toLowerCase() === name.trim().toLowerCase(),
  );
  if (lane !== undefined) return lane;
  const names = queue.lanes.flatMap((one) => one.name ?? []);
  throw new QueueError(
    `no lane ${name}${names.length === 0 ? ": the queue has no lanes" : `; the lanes are ${listed(names)}`}`,
  );
}

/** The lane a task goes to: the one named, else the only one or the pool. */
export function laneFor(queue: Queue, name: string | undefined): Lane {
  if (name !== undefined) return laneNamed(queue, name);
  const [only, ...others] = queue.lanes;
  if (only !== undefined && others.length === 0) return only;
  throw new QueueError(
    `name a lane: ${listed(queue.lanes.flatMap((one) => one.name ?? []))}`,
  );
}

/** Refuses when another session writes the task at this moment. */
function assertNotWritten(writer: Writer, key: string): void {
  const by = writer.editing.find(
    ({ task, session }) => task === key && session !== writer.session,
  );
  if (by !== undefined)
    throw new QueueError(
      `an agent is writing ${key}: it can be removed when the agent is done with it, or two minutes after its last write`,
    );
}

/** Refuses a task that began, ended or was taken out. */
function assertWaiting(key: string, task: QueueTask): void {
  if (isWaiting(task)) return;
  throw new QueueError(
    task.removed !== null
      ? `${key} was removed from its draft: restore it first`
      : `${key} ${stateWords(key, task)}`,
  );
}

/** Its task failed or was cancelled. */
export const hasEnded = ({ state }: QueueTask): boolean =>
  state === "failed" || state === "cancelled";

/** Refuses a task whose text no start will use: one that ended can be changed once it is paused. */
export function assertCanChange(key: string, task: QueueTask): void {
  if (!hasEnded(task) || !task.paused) assertWaiting(key, task);
}

/** Why a task that began or ended is not moved or changed. */
function stateWords(key: string, task: QueueTask): string {
  const { state, taskId, paused } = task;
  const as = taskId === null ? "" : ` as ${taskId}`;
  if (hasEnded(task)) {
    const ended = `${state === "failed" ? "" : "was "}${state}${as}`;
    return paused
      ? `${ended} and is paused: its text can be changed, and to move or drop it, put it back first with ofs queue put-back ${key}, which leaves it paused`
      : `${ended}. Put back, it starts at its next turn, which can be at once, so pause it first: ofs queue pause ${key}, then change it, then ofs queue resume ${key}, which puts it back. Or retry that task`;
  }
  const did = state === "started" ? `has started${as}` : `was ${state}`;
  return `${did} and can no longer be moved or changed`;
}

// ---------------------------------------------------------------------------
// What a task says
// ---------------------------------------------------------------------------

function checked(key: string, given: SomeContent): void {
  if (given.title?.trim() === "") throw new QueueError(`${key} needs a title`);
  if (given.after?.includes(key))
    throw new QueueError(`${key} cannot wait for itself`);
}

export type Where =
  | { draft: string }
  | { lane?: string; front?: boolean }
  | "backlog";

/** Adds a task to a draft, to a lane or to the Backlog. */
export function addTask(
  queue: Queue,
  writer: Writer,
  key: string,
  given: SomeContent & Pick<Content, "title">,
  where: Where,
): Done {
  const problem = ticketKeyProblem(key);
  if (problem !== undefined)
    throw new QueueError(
      `${JSON.stringify(key)} cannot name a task: ${problem}`,
    );
  if (queue.tasks.has(key))
    throw new QueueError(
      `${key} is there already: change it with ofs queue set`,
    );
  checked(key, given);
  if (where !== "backlog" && "draft" in where) {
    const draft = openDraft(queue, where.draft);
    const isNew = writer.session !== undefined;
    queue.tasks.set(key, newTask({ ...given, isNew }));
    draft.tasks = [...draft.tasks, key];
    return {
      summary: `added ${key} to the draft ${draft.name}`,
      draft,
      task: key,
    };
  }
  queue.tasks.set(key, newTask({ ...given, state: "queued" }));
  queue.backlog = [...queue.backlog, key];
  if (where === "backlog")
    return { summary: `added ${key} to the Backlog`, task: key };
  const lane = laneFor(queue, where.lane);
  const to: Place = { kind: "lane", lane };
  const at = where.front === true ? 0 : lane.tasks.length;
  const moved = move(queue, { keys: [key], to, at, othersStay: true });
  return {
    summary: `added ${key} to ${placeWords(to)}${along(moved)}`,
    moved,
    task: key,
  };
}

/** Gives fields of a task another value, and keeps what they said where that is news to somebody. */
function rewrite(
  task: QueueTask,
  given: SomeContent,
  keep: boolean,
): QueueTask {
  const next = { ...task, ...given };
  const changed = CONTENT.filter(
    (field) => !isDeepStrictEqual(task[field], next[field]),
  );
  // What it said first counts, so an older one stays.
  const said: SomeContent = keep
    ? Object.fromEntries(changed.map((field) => [field, task[field]]))
    : {};
  const was = Object.fromEntries(
    Object.entries({ ...said, ...task.was }).filter(
      ([field, old]) =>
        !CONTENT.some(
          (one) => one === field && isDeepStrictEqual(next[one], old),
        ),
    ),
  );
  return newTask({ ...next, was });
}

export function setTask(
  queue: Queue,
  writer: Writer,
  key: string,
  given: SomeContent,
): Done {
  const task = taskNamed(queue, key);
  assertCanChange(key, task);
  checked(key, given);
  const place = placeOf(queue, key);
  const draft = place?.kind === "draft" ? place.draft : undefined;
  const isNews = writer.session !== undefined && !task.isNew;
  queue.tasks.set(key, rewrite(task, given, draft === undefined || isNews));
  const fields = CONTENT.filter((field) => given[field] !== undefined);
  const done: Done = {
    summary: `changed ${key}: ${listed(fields)}`,
    task: key,
  };
  if (draft !== undefined) done.draft = draft;
  if (DETAILS.some((field) => given[field] !== undefined)) done.saved = key;
  return done;
}

/** Brings back a removed task of a draft, or else the text a changed task had. */
export function restoreTask(queue: Queue, key: string): Done {
  const task = taskNamed(queue, key);
  const place = placeOf(queue, key);
  const done: Done = { summary: `restored ${key}`, task: key };
  if (place?.kind === "draft") done.draft = openDraft(queue, place.draft.id);
  if (task.removed !== null) {
    queue.tasks.set(key, { ...task, removed: null });
    return done;
  }
  if (Object.keys(task.was).length === 0)
    throw new QueueError(`${key} was not removed and has no old text`);
  assertCanChange(key, task);
  queue.tasks.set(key, newTask({ ...task, ...task.was, was: {} }));
  return { ...done, summary: `gave ${key} its old text back` };
}

// ---------------------------------------------------------------------------
// Where a task stands
// ---------------------------------------------------------------------------

export type Target =
  | "top"
  | "up"
  | "down"
  | "end"
  | "backlog"
  | { lane: string | undefined; front: boolean }
  | { before: string };

/** The place in the list for each step up or down that changes something, the nearest first. */
function steps(keys: readonly string[], first: string, by: "up" | "down") {
  const at = keys.indexOf(first);
  return by === "up"
    ? Array.from({ length: at }, (_, step) => at - 1 - step)
    : Array.from({ length: keys.length - at - 1 }, (_, step) => at + 2 + step);
}

/** What waits there, and what was removed from a draft: it stands in it until the commit. */
const shownIn = (queue: Queue, place: Place): string[] =>
  tasksIn(queue, place).filter((key) => {
    const state = queue.tasks.get(key)?.state;
    return state === "queued" || state === "draft";
  });

/**
 * The tasks of a whole feature that stands together there, when `keys` are all of it that wait:
 * they are moved as one, with those that were removed from it.
 */
function wholeFeature(
  queue: Queue,
  shown: readonly string[],
  keys: readonly string[],
): string[] | undefined {
  const at = keys.map((key) => shown.indexOf(key));
  const feature = queue.tasks.get(keys[0] ?? "")?.feature;
  if (feature == null) return undefined;
  const isOf = (one: number) =>
    queue.tasks.get(shown[one] ?? "")?.feature === feature;
  let first = Math.min(...at);
  let end = first;
  while (isOf(first - 1)) first -= 1;
  while (isOf(end)) end += 1;
  const whole = shown.slice(first, end);
  const own = new Set(keys);
  const left = whole.filter((key) => !own.has(key));
  const isWhole =
    whole.length === own.size + left.length &&
    left.every((key) => queue.tasks.get(key)?.removed != null);
  return isWhole ? whole : undefined;
}

/** Whether tasks that stand together have one feature on both sides of them. */
function splitsFeature(
  queue: Queue,
  order: readonly string[],
  keys: readonly string[],
): boolean {
  const at = keys.map((key) => order.indexOf(key));
  const [before, after] = [Math.min(...at) - 1, Math.max(...at) + 1].map(
    (one) => queue.tasks.get(order[one] ?? "")?.feature,
  );
  return before != null && before === after;
}

/** One step sooner or later. A whole feature goes past a whole feature, and not in among its tasks. */
function stepped(
  queue: Queue,
  keys: readonly string[],
  place: Place,
  by: "up" | "down",
): string[] {
  const [first = ""] = keys;
  const before = orderIn(queue, place);
  const whole = wholeFeature(queue, shownIn(queue, place), keys);
  const stood = placesOf(queue).map(
    (one) => [one, tasksIn(queue, one)] as const,
  );
  for (const at of steps(tasksIn(queue, place), first, by)) {
    const moved = move(queue, { keys: whole ?? keys, to: place, at });
    const now = orderIn(queue, place);
    const isStep =
      !isDeepStrictEqual(now, before) &&
      !(
        whole !== undefined &&
        splitsFeature(queue, shownIn(queue, place), [...whole, ...moved])
      );
    if (isStep) return moved;
    // It only went past what has begun or ended, or stands among the tasks of another feature.
    for (const [one, tasks] of stood) setTasks(queue, one, tasks);
  }
  return [];
}

/** Moves tasks together, and with them what the order asks for (`order.ts`). */
export function moveTasks(
  queue: Queue,
  keys: readonly string[],
  target: Target,
): Done {
  const [first] = keys;
  if (first === undefined) throw new QueueError("name a task to move");
  for (const key of keys) assertWaiting(key, taskNamed(queue, key));
  const from = placeOf(queue, first);
  if (from === undefined) throw new QueueError(`${first} stands nowhere`);
  const draft = from.kind === "draft" ? from.draft : undefined;
  if (keys.some((key) => !samePlace(placeOf(queue, key), from)))
    throw new QueueError("tasks that move together stand in one place");
  const done = (to: Place, moved: string[], where: string): Done => {
    const what: Done = {
      summary: `moved ${listed(keys)} ${where}${along(moved)}`,
      moved,
      order: orderIn(queue, to),
    };
    if (draft !== undefined) what.draft = draft;
    return what;
  };
  if (target === "up" || target === "down")
    return done(from, stepped(queue, keys, from, target), target);
  const to = placeFor(queue, from, target);
  if (!samePlace(from, to) && [from, to].some(({ kind }) => kind === "draft"))
    throw new QueueError(
      "a task leaves its draft when the draft is committed, and none goes back into one",
    );
  const list = tasksIn(queue, to);
  const at = indexFor(list, target);
  const moved = move(queue, { keys, to, at });
  const where = {
    top: `to the top of ${placeWords(to)}`,
    end: `to the end of ${placeWords(to)}`,
    before: `in ${placeWords(to)}`,
    other: `to ${placeWords(to)}`,
  };
  const words =
    target === "top" || target === "end"
      ? target
      : target !== "backlog" && "before" in target
        ? "before"
        : "other";
  return done(to, moved, where[words]);
}

function placeFor(
  queue: Queue,
  from: Place,
  target: Exclude<Target, "up" | "down">,
): Place {
  if (target === "top" || target === "end") return from;
  if (target === "backlog") return BACKLOG;
  if ("lane" in target)
    return { kind: "lane", lane: laneFor(queue, target.lane) };
  taskNamed(queue, target.before);
  const to = placeOf(queue, target.before);
  if (to === undefined) throw new QueueError(`${target.before} stands nowhere`);
  return to;
}

function indexFor(
  list: readonly string[],
  target: Exclude<Target, "up" | "down">,
): number {
  if (target === "top") return 0;
  if (target === "end" || target === "backlog") return list.length;
  if ("before" in target) return list.indexOf(target.before);
  return target.front ? 0 : list.length;
}

/** Takes a task out: of its draft, where it stays marked until the commit, or out of the queue for good. */
export function dropTask(queue: Queue, writer: Writer, key: string): Done {
  const task = taskNamed(queue, key);
  assertWaiting(key, task);
  const place = placeOf(queue, key);
  if (place?.kind !== "draft") {
    queue.tasks.set(key, { ...task, state: "dropped" });
    return { summary: `dropped ${key}`, task: key };
  }
  assertNotWritten(writer, key);
  const removed = writer.session === undefined ? "seen" : "unseen";
  queue.tasks.set(key, { ...task, removed });
  const { draft } = place;
  return { summary: `removed ${key} from the draft ${draft.name}`, draft };
}

/**
 * Forgets tasks that are gone from the store: nothing waits for them, and they stand nowhere. Gives
 * a note for each task that is left and waited for one of them.
 */
export function forget(queue: Queue, keys: readonly string[]): string[] {
  const notes: string[] = [];
  for (const key of keys) queue.tasks.delete(key);
  for (const [key, task] of queue.tasks)
    if (task.after.some((one) => keys.includes(one))) {
      const gone = task.after.filter((one) => keys.includes(one));
      notes.push(`${key} no longer waits for ${listed(gone)}`);
      queue.tasks.set(key, {
        ...task,
        after: task.after.filter((one) => !keys.includes(one)),
      });
    }
  for (const place of placesOf(queue))
    setTasks(
      queue,
      place,
      tasksIn(queue, place).filter((key) => !keys.includes(key)),
    );
  return notes;
}
