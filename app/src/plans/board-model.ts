/**
 * The queue as it is drawn, worked out from what the runtime says of it: a column for each lane with
 * what has begun, what comes next and the rest under its features, and the Backlog. Pure.
 */
import type { QueueTarget } from "../../../src/app/act-queue.ts";
import {
  type Block,
  blocksOf,
  markOf,
  type TasksByKey,
  tasksIn,
} from "./draft-model.ts";
import type { Lit } from "./draft-rows.tsx";
import type { MarkId } from "./model.ts";
import type { QueueData, QueuedTask } from "./queue-reads.ts";
import type { PlansData, TaskData } from "./reads.ts";

/** What the queue without lanes is called where a lane has its name. */
const POOL = "Queue";
export const BACKLOG_ID = "backlog";

export interface Column {
  /** What its list is found by. */
  readonly id: string;
  /** None for the queue without lanes. */
  readonly lane: string | undefined;
  readonly title: string;
  readonly paused: boolean;
  /** What has begun: what waits for the person first. */
  readonly now: readonly QueuedTask[];
  readonly next: QueuedTask | undefined;
  /** The key of its task that gets the next slot that frees, when it is this lane's turn. */
  readonly free: string | undefined;
  readonly later: readonly Block[];
  /** The keys that have not begun, in their order. */
  readonly order: readonly string[];
}

export const laneId = (lane: string | undefined) =>
  lane === undefined ? "pool" : `lane ${lane}`;

/** Where a task goes that is put behind the others of a lane, or in front of them. */
export const targetOf = (
  { lane }: Pick<Column, "lane">,
  front: boolean,
): QueueTarget => ({ ...(lane !== undefined && { lane }), front });

const waits = ({ state }: QueuedTask) => state === "queued";
const hasBegun = ({ state }: QueuedTask) =>
  state === "started" || state === "failed" || state === "cancelled";

/** Whether what the runtime keeps is what the tab shows: else the order is one that is kept as a file. */
export const isInUse = (
  queue: QueueData | undefined,
  plans: PlansData["plans"],
): queue is QueueData =>
  queue !== undefined &&
  (plans === null ||
    queue.lanes.length > 0 ||
    queue.tasks.some(({ state }) => state !== "draft"));

/** How a task stands by its mark: what runs and what waits for the person is said with the plans. */
export function standOf(
  task: QueuedTask,
  told: ReadonlyMap<string, TaskData>,
): MarkId {
  if (task.state === "started") {
    const state = told.get(task.key)?.state;
    return state === "person" || state === "paused" ? state : "running";
  }
  // It ended and was paused: it starts again when it is resumed.
  if (task.paused && hasBegun(task)) return "paused";
  const mark = markOf(task);
  if (task.state !== "queued" || mark === "paused") return mark;
  if (task.byPerson === true) return "person";
  if (told.get(task.key)?.state === "away") return "away";
  return task.needsDetails ? "waiting" : mark;
}

/** The tasks that failed and made the queue pause by itself, if it did: what it says names each with its run. */
export const stoppedBy = ({
  tasks,
  stopped,
}: Pick<QueueData, "tasks" | "stopped">): readonly QueuedTask[] | undefined =>
  stopped === undefined
    ? undefined
    : tasks.filter(
        ({ key, taskId }) =>
          taskId !== null && stopped.includes(`${key} as ${taskId} `),
      );

const FIRST: readonly MarkId[] = ["person", "running", "paused"];

/** The next one by the runtime; while that is one that has begun, the first that could start after it. */
function nextIn(
  next: { readonly key: string | null; readonly task: string | null } | null,
  queued: readonly QueuedTask[],
): QueuedTask | undefined {
  const said =
    next?.task === null
      ? queued.find(({ key }) => key === next.key)
      : undefined;
  return said ?? queued.find(({ canStart }) => canStart === true) ?? queued[0];
}

/** The features of a lane without what comes next, which moves with its feature all the same. */
function laterOf(
  queued: readonly QueuedTask[],
  next: QueuedTask | undefined,
): Block[] {
  const at = queued.findIndex((task) => task === next);
  return blocksOf(queued.filter((task) => task !== next)).map((block) => {
    const places = block.tasks.map((task) => queued.indexOf(task));
    const isBeside =
      next !== undefined &&
      next.feature === block.tasks[0]?.feature &&
      at >= Math.min(...places) - 1 &&
      at <= Math.max(...places) + 1;
    if (!isBeside) return block;
    const all = [...places, at].toSorted((a, b) => a - b);
    return { ...block, moves: all.flatMap((one) => queued[one]?.key ?? []) };
  });
}

/** Which of a lane's tasks starts in its turn: one that has begun and waits for a slot goes first. */
function starterOf(
  next: { readonly key: string | null; readonly task: string | null } | null,
  queued: QueuedTask | undefined,
): string | undefined {
  if (next !== null && next.task !== null) return next.key ?? undefined;
  return queued?.canStart === true ? queued.key : undefined;
}

/** The lanes in their order, or the one pool of a queue without them. */
export function columnsOf(
  queue: QueueData,
  byKey: TasksByKey,
  told: ReadonlyMap<string, TaskData>,
): Column[] {
  const { nextFree } = queue;
  const free = nextFree && "lane" in nextFree ? nextFree : undefined;
  const lanes =
    queue.lanes.length > 0
      ? queue.lanes
      : [{ name: null, paused: false, tasks: [], next: null, ...queue.pool }];
  return lanes.map(({ name, paused, tasks, next = null }) => {
    const all = tasksIn(byKey, tasks);
    const queued = all.filter(waits);
    const isNext = nextIn(next, queued);
    const gets = free?.lane === name ? starterOf(next, isNext) : undefined;
    // Among many that have begun the one that starts next is not under the rest.
    const rank = (task: QueuedTask) =>
      task.key === gets ? 0 : FIRST.indexOf(standOf(task, told));
    return {
      id: laneId(name ?? undefined),
      lane: name ?? undefined,
      title: name ?? POOL,
      paused,
      now: all.filter(hasBegun).toSorted((a, b) => rank(a) - rank(b)),
      next: isNext,
      free: gets,
      later: laterOf(queued, isNext),
      order: queued.map(({ key }) => key),
    };
  });
}

/** What is opened and closed: a feature in a lane or the Backlog, and the rest of what runs. */
export const foldOf = (place: string, block: string) =>
  `queue ${place} ${block}`;
export const nowFold = (place: string) => `queue ${place} now`;

export interface BoardData {
  readonly byKey: TasksByKey;
  readonly columns: readonly Column[];
  readonly backlog: readonly Block[];
  /** The keys of the Backlog, in their order. */
  readonly aside: readonly string[];
}

export function boardOf(
  queue: QueueData,
  told: ReadonlyMap<string, TaskData>,
): BoardData {
  const byKey = new Map(queue.tasks.map((task) => [task.key, task]));
  const aside = tasksIn(byKey, queue.backlog).filter(waits);
  return {
    byKey,
    columns: columnsOf(queue, byKey, told),
    backlog: blocksOf(aside),
    aside: aside.map(({ key }) => key),
  };
}

/** How many features of each list are open before anybody opens one. */
const OPEN = 2;

export const openAtFirst = ({ columns, backlog }: BoardData): string[] =>
  [
    ...columns.map(({ id, later }) => ({ id, blocks: later })),
    { id: BACKLOG_ID, blocks: backlog },
  ].flatMap(({ id, blocks }) =>
    blocks.slice(0, OPEN).map((block) => foldOf(id, block.id)),
  );

/** The most of what runs in a lane, and how many of it are shown when there are more. */
const MOST_NOW = 5;
const SHOWN_NOW = 4;

export const nowShown = <T>(now: readonly T[], open: boolean): readonly T[] =>
  open || now.length <= MOST_NOW ? now : now.slice(0, SHOWN_NOW);

/** What must be open for the row of a task to be there. */
export function foldsOverTask(
  { columns, backlog }: BoardData,
  key: string,
): string[] {
  const has = ({ tasks }: { readonly tasks: readonly QueuedTask[] }) =>
    tasks.some((task) => task.key === key);
  return [
    ...columns.flatMap(({ id, later, now }) => [
      ...later.filter(has).map((block) => foldOf(id, block.id)),
      ...(has({ tasks: now }) && !has({ tasks: nowShown(now, false) })
        ? [nowFold(id)]
        : []),
    ]),
    ...backlog.filter(has).map((block) => foldOf(BACKLOG_ID, block.id)),
  ];
}

/** Every key the page draws a row for, once what it is in is open. */
export const keysOn = ({ columns, aside }: BoardData): string[] => [
  ...columns.flatMap(({ now, order }) => [
    ...now.map(({ key }) => key),
    ...order,
  ]),
  ...aside,
];

function reached(from: string, next: (key: string) => readonly string[]) {
  const found = new Set<string>();
  const open = [from];
  for (let key = open.pop(); key !== undefined; key = open.pop())
    for (const one of next(key))
      if (!found.has(one)) {
        found.add(one);
        open.push(one);
      }
  found.delete(from);
  return found;
}

const isLeft = (task: QueuedTask | undefined) =>
  task !== undefined && (waits(task) || hasBegun(task));

/** What a task needs that has not landed, and what waits for it, however long the way is. */
export function connectedTo(
  byKey: TasksByKey,
  key: string,
): ReadonlyMap<string, Lit> {
  const all = [...byKey.values()].filter(isLeft);
  const needed = reached(key, (one) =>
    (byKey.get(one)?.after ?? []).filter((other) => isLeft(byKey.get(other))),
  );
  const waiting = reached(key, (one) =>
    all.filter(({ after }) => after.includes(one)).map((task) => task.key),
  );
  return new Map<string, Lit>([
    ...[...needed].map((one) => [one, "needed"] as const),
    ...[...waiting].map((one) => [one, "waits"] as const),
    [key, "same"],
  ]);
}

/** Whether what moves needs any of these: else they need what moves. */
export const needsAny = (
  byKey: TasksByKey,
  keys: readonly string[],
  along: readonly string[],
): boolean =>
  keys.some((key) => {
    const tied = connectedTo(byKey, key);
    return along.some((one) => tied.get(one) === "needed");
  });

/** What a mark says in full. */
export function saysOf(task: QueuedTask, mark: MarkId): string {
  if (mark === "person") return "Needs you";
  if (mark === "away") return `On ${task.on ?? "another machine"}`;
  if (mark === "paused") return "Paused";
  if (task.ticketLanded === true)
    return "Not started: its ticket is already on the branch it lands on";
  const left = task.waitsFor.filter(
    ({ landed, dropped }) => !landed && dropped !== true,
  );
  if (left.length > 0)
    return `Waiting for ${left.map(({ key, title = key }) => title).join(" and ")}`;
  return task.needsDetails ? "Needs details before it can start" : "Ready";
}
