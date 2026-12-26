/**
 * Takes one change back. Where nothing was changed since, every field gets the value it had. Else
 * the tasks go back to where they stood, as far as they are still where the change put them, and a
 * field that was changed since is a reason to refuse.
 */
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { QueueChange, QueueDiff } from "../exec/queue-record.js";
import type { Done } from "./edits.js";
import { isList, keysOf } from "./history.js";
import {
  type Fields,
  flat,
  type Place,
  placesOf,
  type Queue,
  QueueError,
  queueOf,
  nameOf,
  setTasks,
  tasksIn,
  taskSlots,
} from "./model.js";
import { settleSlots, share } from "./slots.js";

/** The changes that can be taken back, and what a person calls each. */
const CAN_UNDO: ReadonlySet<string> = new Set([
  "commit",
  "delete-lane",
  "discard-draft",
  "drop",
  "move",
]);

/** Whether the field is the list of the lanes, of the drafts or of the plans. */
const isIndex = ({ thing, field }: QueueDiff): boolean =>
  thing === "queue" && ["lanes", "drafts", "plans"].includes(field);

const isSlots = ({ thing, field }: QueueDiff): boolean =>
  thing.startsWith("lane:") && (field === "slots" || field === "given");

/** `now` with each of `wanted` that is missing put after the one it stood after in `before`. */
function putBack(
  now: readonly string[],
  before: readonly string[],
  wanted: (key: string) => boolean,
): string[] {
  const out = [...now];
  let at = 0;
  for (const key of before) {
    const found = out.indexOf(key);
    if (found >= 0) at = found + 1;
    else if (wanted(key)) {
      out.splice(at, 0, key);
      at += 1;
    }
  }
  return out;
}

function put(fields: Fields, diff: QueueDiff, value: QueueDiff["old"]): void {
  const of = fields.get(diff.thing) ?? new Map<string, QueueDiff["old"]>();
  if (value === null) of.delete(diff.field);
  else of.set(diff.field, value);
  if (of.size === 0) fields.delete(diff.thing);
  else fields.set(diff.thing, of);
}

const valueOf = (fields: Fields, { thing, field }: QueueDiff) =>
  fields.get(thing)?.get(field) ?? null;

/** What a field that was changed since gets when a commit is taken back; undefined for a refusal. */
function mergedForCommit(
  diff: QueueDiff,
  now: QueueDiff["old"],
): QueueDiff["old"] | undefined {
  const key = diff.thing.slice("task:".length);
  if (diff.field === "was") {
    const fields = z.record(z.string(), z.json());
    return { ...fields.parse(now ?? {}), ...fields.parse(diff.old ?? {}) };
  }
  if (diff.field !== "state") return undefined;
  if (now !== "queued" && now !== "dropped")
    throw new QueueError(
      `${key} ${now === "started" || now === "landed" ? "has" : "was started and"} ${String(now)}, so the commit can no longer be taken back`,
    );
  return diff.old;
}

/** Puts the tasks of a change back in the lists they stood in. */
function placesBack(queue: Queue, change: QueueChange): void {
  const lists = change.diffs.filter(isList);
  const was = new Map<string, string>();
  const wentTo = new Map<string, string>();
  for (const { thing, old, new: now } of lists) {
    for (const key of keysOf(old))
      if (!keysOf(now).includes(key)) was.set(key, thing);
    for (const key of keysOf(now))
      if (!keysOf(old).includes(key)) wentTo.set(key, thing);
  }
  const standsIn = new Map(
    placesOf(queue).flatMap((place) =>
      tasksIn(queue, place).map((key) => [key, place] as const),
    ),
  );
  const places = new Map<string, Place>(
    placesOf(queue).map((place) => [nameOf(place), place]),
  );
  const returns = new Set(
    [...was].flatMap(([key, thing]) => {
      const place = standsIn.get(key);
      const stayed = place === undefined || nameOf(place) === wentTo.get(key);
      const ofDraft = thing.startsWith("draft:");
      if (!queue.tasks.has(key) || !(stayed || ofDraft)) return [];
      if (!places.has(thing))
        throw new QueueError(`the place ${key} stood in is gone`);
      return [key];
    }),
  );
  for (const place of places.values())
    setTasks(
      queue,
      place,
      tasksIn(queue, place).filter((key) => !returns.has(key)),
    );
  for (const { thing, old } of lists) {
    const place = places.get(thing);
    if (place !== undefined)
      setTasks(
        queue,
        place,
        putBack(
          tasksIn(queue, place),
          keysOf(old),
          (key) => returns.has(key) && was.get(key) === thing,
        ),
      );
  }
}

/** The queue with the change taken back, where something else was changed since. */
function merged(fields: Fields, change: QueueChange, slots: number): Queue {
  for (const diff of change.diffs) {
    const now = valueOf(fields, diff);
    if (isList(diff)) continue;
    if (isDeepStrictEqual(now, diff.new)) put(fields, diff, diff.old);
    else if (isIndex(diff)) {
      const old = keysOf(diff.old);
      const added = keysOf(diff.new).filter((one) => !old.includes(one));
      const left = keysOf(now).filter((one) => !added.includes(one));
      put(
        fields,
        diff,
        putBack(left, old, (one) => !keysOf(diff.new).includes(one)),
      );
    } else if (!isSlots(diff)) {
      const value =
        change.kind === "commit" ? mergedForCommit(diff, now) : undefined;
      if (value === undefined)
        throw new QueueError(
          `${diff.field} of ${diff.thing} was changed since, so change ${change.seq} cannot be taken back`,
        );
      put(fields, diff, value);
    }
  }
  const queue = queueOf(fields, slots);
  placesBack(queue, change);
  const sum = queue.lanes.reduce((all, lane) => all + lane.slots, 0);
  if (sum !== taskSlots(queue)) {
    // The lane that is back has what it had; the others share the rest.
    const back = queue.lanes.find(({ id }) =>
      change.diffs.some(
        (diff) =>
          diff.thing === `lane:${id}` &&
          diff.field === "slots" &&
          diff.new === null,
      ),
    );
    if (back !== undefined) back.slots = Math.min(back.slots, taskSlots(queue));
    share(queue, back);
    if (back !== undefined) settleSlots(queue);
  }
  return queue;
}

interface Undone {
  queue: Queue;
  done: Done;
}

/** Takes back `change`; gives the queue as it then is. */
export function undo(queue: Queue, change: QueueChange): Undone {
  if (!CAN_UNDO.has(change.kind))
    throw new QueueError(
      `change ${change.seq} cannot be taken back: it ${change.summary}. A commit, a move, a removed task, a deleted lane and a discarded draft can`,
    );
  const fields = flat(queue);
  const untouched = change.diffs.every((diff) =>
    isDeepStrictEqual(valueOf(fields, diff), diff.new),
  );
  if (!untouched && change.kind === "move")
    throw new QueueError(
      `the order was changed again after change ${change.seq}, so it cannot be taken back: move the tasks instead`,
    );
  if (untouched) for (const diff of change.diffs) put(fields, diff, diff.old);
  const { total } = queue;
  const back = untouched
    ? queueOf(fields, total)
    : merged(fields, change, total);
  // A draft is not paused, and what was dropped from the queue is marked removed in it.
  for (const { tasks } of back.drafts)
    for (const key of tasks) {
      const task = back.tasks.get(key);
      const now = queue.tasks.get(key);
      if (task === undefined || now === undefined) continue;
      if (now.state === "dropped" && task.state === "draft")
        task.removed = "seen";
      if (now.state !== "draft") task.paused = false;
    }
  const names = [
    ...back.lanes.flatMap(({ name }) => name?.toLowerCase() ?? []),
    ...back.drafts.flatMap(({ name, committed }) =>
      committed === null ? [`draft ${name}`] : [],
    ),
  ];
  const twice = names.find((name, at) => names.indexOf(name) !== at);
  if (twice !== undefined)
    throw new QueueError(
      `the name ${twice} was given again since: rename that one first`,
    );
  return {
    queue: back,
    done: { summary: `took back change ${change.seq}: ${change.summary}` },
  };
}
