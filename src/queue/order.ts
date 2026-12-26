/**
 * The one rule of the order: a task never stands before one it needs in the same lane, and nothing
 * in a lane needs a task in the Backlog. A move takes along only what would end up on the wrong
 * side: going sooner brings what the task needs, going later takes what needs it.
 */
import {
  BACKLOG,
  isWaiting,
  type Place,
  placeOf,
  placesOf,
  type Queue,
  QueueError,
  samePlace,
  setTasks,
  tasksIn,
} from "./model.js";

/** Everything reached from `keys` by `next`, without `keys` themselves. */
function reached(
  keys: readonly string[],
  next: (key: string) => readonly string[],
): Set<string> {
  const found = new Set<string>();
  const open = [...keys];
  for (let key = open.pop(); key !== undefined; key = open.pop())
    for (const one of next(key))
      if (!found.has(one)) {
        found.add(one);
        open.push(one);
      }
  for (const key of keys) found.delete(key);
  return found;
}

/** The waiting tasks a waiting task needs directly: those of a draft and of the queue are apart. */
function needs(queue: Queue, key: string): string[] {
  const task = queue.tasks.get(key);
  if (task === undefined || !isWaiting(task)) return [];
  return task.after.filter((one) => {
    const needed = queue.tasks.get(one);
    return (
      needed !== undefined && isWaiting(needed) && needed.state === task.state
    );
  });
}

/** The waiting tasks that need each task directly. */
function needers(queue: Queue): (key: string) => readonly string[] {
  const by = new Map<string, string[]>();
  for (const key of queue.tasks.keys())
    for (const needed of needs(queue, key))
      by.set(needed, [...(by.get(needed) ?? []), key]);
  return (key) => by.get(key) ?? [];
}

/** `keys` with each after those of them it needs, and otherwise in their order. */
function inOrder(queue: Queue, keys: readonly string[]): string[] {
  const among = new Set(keys);
  const out = new Set<string>();
  const put = (key: string) => {
    if (!among.delete(key)) return;
    for (const needed of needs(queue, key)) put(needed);
    out.add(key);
  };
  for (const key of keys) put(key);
  return [...out];
}

/** The tasks that wait for each other in a circle, when some do. */
function circleIn(queue: Queue): string[] | undefined {
  const done = new Set<string>();
  const walk = (key: string, path: string[]): string[] | undefined => {
    if (path.includes(key)) return [...path.slice(path.indexOf(key)), key];
    if (done.has(key)) return undefined;
    for (const needed of queue.tasks.get(key)?.after ?? []) {
      const circle = walk(needed, [...path, key]);
      if (circle !== undefined) return circle;
    }
    done.add(key);
    return undefined;
  };
  for (const key of queue.tasks.keys()) {
    const circle = walk(key, []);
    if (circle !== undefined) return circle;
  }
  return undefined;
}

export interface Move {
  keys: readonly string[];
  to: Place;
  /** The place in the list as it is now: before the task that stands there. */
  at: number;
  /** What it needs in another lane stays there, and it waits for it: how a draft is committed. */
  othersStay?: boolean;
}

/** Puts the tasks there with what has to come along, and gives the keys of what did. */
export function move(queue: Queue, asked: Move): string[] {
  const { keys, to, at, othersStay = false } = asked;
  const there = tasksIn(queue, to);
  const stands = new Map<string, Place>();
  for (const place of placesOf(queue))
    for (const key of tasksIn(queue, place)) stands.set(key, place);
  const isThere = (key: string) => samePlace(stands.get(key), to);
  const goesLater = keys.every(
    (key) => isThere(key) && there.indexOf(key) < at,
  );

  const pulled = [...reached(keys, (key) => needs(queue, key))].filter(
    (key) => {
      if (isThere(key)) return there.indexOf(key) >= at;
      if (to.kind !== "lane" || goesLater) return false;
      return !othersStay || stands.get(key)?.kind === "backlog";
    },
  );
  const pushed = [...reached([...keys, ...pulled], needers(queue))].filter(
    (key) => (isThere(key) ? there.indexOf(key) < at : to.kind === "backlog"),
  );
  const going = new Set([...keys, ...pulled, ...pushed]);
  // Those that stand there first, then place by place.
  const before = [to, ...placesOf(queue).filter((one) => !samePlace(one, to))]
    .flatMap((place) => tasksIn(queue, place))
    .filter((key) => going.has(key));
  const sorted = inOrder(queue, before);
  const index = there.slice(0, at).filter((key) => !going.has(key)).length;
  for (const place of placesOf(queue))
    setTasks(
      queue,
      place,
      tasksIn(queue, place).filter((key) => !going.has(key)),
    );
  const left = tasksIn(queue, to);
  setTasks(queue, to, [
    ...left.slice(0, index),
    ...sorted,
    ...left.slice(index),
  ]);
  return sorted.filter((key) => !keys.includes(key));
}

/**
 * Makes the rule hold after a change that was no move: a task got something to wait for, or one
 * that had begun waits again. What needs a task in the Backlog goes there too, so nothing that a
 * person set aside comes into a lane by itself. Gives the keys of what moved.
 */
export function settle(queue: Queue): string[] {
  const circle = circleIn(queue);
  if (circle !== undefined)
    throw new QueueError(
      `these tasks would wait for each other: ${circle.join(" after ")}`,
    );
  const moved = new Set<string>();
  const need = reached(queue.backlog, needers(queue));
  const leave = queue.lanes.flatMap(({ tasks }) =>
    tasks.filter((key) => need.has(key)),
  );
  for (const lane of queue.lanes)
    lane.tasks = lane.tasks.filter((key) => !need.has(key));
  queue.backlog = [...queue.backlog, ...leave];
  for (const key of leave) moved.add(key);
  for (const place of placesOf(queue)) {
    const keys = tasksIn(queue, place);
    const sorted = inOrder(queue, keys);
    // What stands before another now and did not: it came along.
    for (const [at, key] of sorted.entries())
      if (keys.indexOf(key) > at) moved.add(key);
    setTasks(queue, place, sorted);
  }
  return [...moved];
}

/** Whether the rule holds everywhere; what breaks it, in words, when it does not. */
export function brokenRule(queue: Queue): string | undefined {
  for (const place of placesOf(queue)) {
    const keys = tasksIn(queue, place);
    for (const [at, key] of keys.entries())
      for (const needed of needs(queue, key)) {
        if (keys.indexOf(needed) > at) return `${key} stands before ${needed}`;
        if (place.kind === "lane" && samePlace(placeOf(queue, needed), BACKLOG))
          return `${key} needs ${needed}, which is in the Backlog`;
      }
  }
  return undefined;
}
