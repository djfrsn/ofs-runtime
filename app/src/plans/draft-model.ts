/** What a draft shows, worked out from the queue: its blocks, its lines, its counts. Pure. */
import { numberText } from "../kit/format.ts";
import type { MarkId } from "./model.ts";
import { countText } from "./queue-acts.ts";
import type { DraftData, QueueData, QueuedTask } from "./queue-reads.ts";

export type TasksByKey = ReadonlyMap<string, QueuedTask>;

export const byKeyOf = ({ tasks }: Pick<QueueData, "tasks">): TasksByKey =>
  new Map(tasks.map((task) => [task.key, task]));

/** The tasks of a list, without those the queue no longer has. */
export const tasksIn = (
  byKey: TasksByKey,
  keys: readonly string[],
): QueuedTask[] => keys.flatMap((key) => byKey.get(key) ?? []);

/** Two by their names, more by their number. */
export const alongText = (byKey: TasksByKey, keys: readonly string[]) =>
  keys.length > 2
    ? countText(keys.length, "task")
    : keys.map((key) => byKey.get(key)?.title ?? key).join(" and ");

/** Tasks that stand one after the other and are of one feature. */
export interface Block {
  /** What it is known by while the draft changes. */
  readonly id: string;
  readonly feature: string;
  readonly tasks: readonly QueuedTask[];
  /** What is moved with it, where that is more than the tasks that are listed. */
  readonly moves?: readonly string[];
}

/** What tasks of no feature are listed under, as the tab Plans says it. */
export const NO_FEATURE = "Tasks";

/** In the order of the draft. A feature whose tasks do not stand together is there more than once. */
export function blocksOf(tasks: readonly QueuedTask[]): Block[] {
  const blocks: { id: string; feature: string; tasks: QueuedTask[] }[] = [];
  for (const task of tasks) {
    const feature = task.feature ?? NO_FEATURE;
    const last = blocks.at(-1);
    if (last?.feature === feature) last.tasks.push(task);
    else {
      const same = blocks.filter((one) => one.feature === feature).length;
      blocks.push({ id: `${same} ${feature}`, feature, tasks: [task] });
    }
  }
  return blocks;
}

/** The deepest a row is set in: one that waits for the last of a longer chain names it instead. */
const DEEPEST = 4;

/** One place before a row's mark: whether a line passes it, ends at the row, or neither. */
export type Rail = "pass" | "turn" | "turn-pass" | "none";

export interface Row {
  readonly task: QueuedTask;
  /** The task of the block it hangs under. */
  readonly under: QueuedTask | undefined;
  /** From the outermost in. The last one ends at the row's mark. */
  readonly rails: readonly Rail[];
  /** A line begins at its mark, or passes behind it. */
  readonly leads: boolean;
  readonly passes: boolean;
  /** What else it waits for, which no line says. */
  readonly after: QueuedTask["waitsFor"];
}

/** The rows of a block with the lines from each task to those that wait for it. */
export function rowsOf(tasks: readonly QueuedTask[]): Row[] {
  const place = new Map(tasks.map(({ key }, at) => [key, at]));
  const level: number[] = [];
  const parent = tasks.map((task, at) => {
    // The nearest over it of those it waits for.
    const [near] = task.after
      .flatMap((key) => place.get(key) ?? [])
      .filter((one) => one < at && (level[one] ?? 0) < DEEPEST)
      .toSorted((a, b) => b - a);
    level[at] = near === undefined ? 0 : (level[near] ?? 0) + 1;
    return near;
  });
  /** Whether a row under this one hangs from a mark that stands at `depth`, over it or in it. */
  const goesOn = (at: number, depth: number, from: (one: number) => boolean) =>
    parent.some(
      (one, child) =>
        child > at && one !== undefined && from(one) && level[one] === depth,
    );
  return tasks.map((task, at) => {
    const depth = level[at] ?? 0;
    const under = parent[at];
    const rails = Array.from({ length: depth }, (_, one): Rail => {
      const on = goesOn(at, one, (from) => from < at);
      if (one < depth - 1) return on ? "pass" : "none";
      return on ? "turn-pass" : "turn";
    });
    const hangs = under === undefined ? undefined : tasks[under];
    return {
      task,
      under: hangs,
      rails,
      leads: goesOn(at, depth, (from) => from === at),
      passes: goesOn(at, depth, (from) => from < at),
      after: task.waitsFor.filter(({ key }) => key !== hangs?.key),
    };
  });
}

/** How a task stands, as its mark says it. */
export function markOf(task: QueuedTask | undefined): MarkId {
  if (task === undefined) return "waiting";
  if (task.state === "landed") return "done";
  if (task.state === "started") return "running";
  // It starts again only when a person retries it or puts it back.
  if (task.state === "failed" || task.state === "cancelled") return "person";
  if (task.state === "dropped" || task.removed === true) return "dropped";
  if (task.paused) return "paused";
  const waits = task.waitsFor.some(
    ({ landed, dropped }) => !landed && dropped !== true,
  );
  return waits ? "waiting" : "not-started";
}

export const changesIn = ({ news }: DraftData) =>
  news.new + news.changed + news.removed;

export const NEWS_WORDS = {
  new: "New",
  changed: "Changed",
  removed: "Removed",
} as const;

export interface DraftCount {
  readonly tasks: number;
  readonly features: number;
  /** Tasks without details that no agent writes at this moment. */
  readonly bare: number;
}

/** What a commit would take: what was removed does not count. */
export function countOf(tasks: readonly QueuedTask[]): DraftCount {
  const kept = tasks.filter(({ removed }) => removed !== true);
  return {
    tasks: kept.length,
    features: new Set(kept.map(({ feature }) => feature ?? NO_FEATURE)).size,
    bare: kept.filter(({ needsDetails, editing }) => needsDetails && !editing)
      .length,
  };
}

/** `2 need details`, or nothing. */
export const bareText = (bare: number) =>
  bare === 0
    ? undefined
    : `${numberText(bare)} ${bare === 1 ? "needs" : "need"} details`;

/** `7 criteria · 2 documents`: what the request comes with. */
export function detailText({ criteria, documents }: QueuedTask): string {
  const many = criteria.length;
  return [
    `${numberText(many)} ${many === 1 ? "criterion" : "criteria"}`,
    ...(documents.length === 0
      ? []
      : [countText(documents.length, "document")]),
  ].join(" · ");
}

/** A draft, a lane, the Backlog or the pool, by the words over a window. */
export interface Standing {
  readonly name: string;
  readonly keys: readonly string[];
}

/** Where a task stands, and the tasks beside it there. */
export function standsIn(
  queue: QueueData,
  { key, place }: QueuedTask,
): Standing {
  const draft = queue.drafts.find(({ id }) => id === draftOf(queue, key));
  if (draft !== undefined) return { name: draft.name, keys: draft.tasks };
  if (place?.backlog === true) return { name: "Backlog", keys: queue.backlog };
  const lane = queue.lanes.find(({ name }) => name === place?.lane);
  if (lane !== undefined) return { name: lane.name, keys: lane.tasks };
  return { name: "Queue", keys: queue.pool?.tasks ?? [key] };
}

/** The id of the draft a task is in. */
export const draftOf = (
  { drafts }: Pick<QueueData, "drafts">,
  key: string,
): string | undefined => drafts.find(({ tasks }) => tasks.includes(key))?.id;

/** One line of the small list of where the tasks of a draft would sit. */
export type Seat =
  | { readonly kind: "more"; readonly count: number }
  | { readonly kind: "beside" | "along"; readonly key: string }
  | { readonly kind: "draft"; readonly count: number };

/**
 * The order a commit would leave, in short: the draft's own tasks as one line, each that comes along,
 * the neighbour on either side of those, and how many more there are.
 */
export function seatsOf(
  {
    order,
    moved,
  }: { readonly order: readonly string[]; readonly moved: readonly string[] },
  draft: readonly string[],
): Seat[] {
  const own = new Set(draft);
  const along = new Set(moved);
  const touches = (at: number) => {
    const key = order[at];
    return key !== undefined && (own.has(key) || along.has(key));
  };
  const seats: Seat[] = [];
  for (const [at, key] of order.entries()) {
    const last = seats.at(-1);
    if (own.has(key)) {
      if (last?.kind === "draft")
        seats.splice(-1, 1, { kind: "draft", count: last.count + 1 });
      else seats.push({ kind: "draft", count: 1 });
    } else if (along.has(key)) seats.push({ kind: "along", key });
    else if (touches(at - 1) || touches(at + 1))
      seats.push({ kind: "beside", key });
    else if (last?.kind === "more")
      seats.splice(-1, 1, { kind: "more", count: last.count + 1 });
    else seats.push({ kind: "more", count: 1 });
  }
  return seats;
}

/** In front of which task a drop stands: `end` after the last, nothing where nothing would change. */
export function dropTarget(
  order: readonly string[],
  moving: readonly string[],
  /** The row it was dropped at, and on which side of it. */
  at: { readonly key: string; readonly side: "before" | "after" },
): { readonly before: string } | "end" | undefined {
  const goes = new Set(moving);
  let from = order.indexOf(at.key) + (at.side === "after" ? 1 : 0);
  while (goes.has(order[from] ?? "")) from += 1;
  const next = order[from];
  const rest = order.filter((key) => !goes.has(key));
  const placed = next === undefined ? rest.length : rest.indexOf(next);
  const after = [...rest.slice(0, placed), ...moving, ...rest.slice(placed)];
  if (after.every((key, one) => key === order[one])) return undefined;
  return next === undefined ? "end" : { before: next };
}
