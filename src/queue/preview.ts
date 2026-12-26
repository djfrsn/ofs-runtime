/**
 * What a change of the queue would do, worked out on the queue as it is by the function that would
 * make it. Nothing is written: who asks shows it before it is done (`ofs queue … --dry-run`, the
 * control room's commit window, its menu for a move, its drag and its question before a lane is deleted).
 */
import type { Store } from "../exec/store.js";
import { commitDraft } from "./drafts.js";
import {
  type Done,
  laneNamed,
  moveTasks,
  type Target,
  type Writer,
} from "./edits.js";
import type { Facts } from "./facts.js";
import { besideOf, deleteLane } from "./lanes.js";
import { diffsOf, flat, placeOf, type Queue } from "./model.js";
import { settle } from "./order.js";
import { readQueue } from "./view.js";
import { editingNow, type Written } from "./write.js";

/** What `act` would do; its number of a change is always `null`. */
export function previewOf(
  store: Store | undefined,
  facts: Facts,
  act: (queue: Queue, writer: Writer) => Done,
): Written & { same: boolean } {
  const work = () => {
    const queue = readQueue(store, facts);
    const before = flat(queue);
    const editing = store === undefined ? [] : editingNow(store);
    const now = store?.now() ?? Date.now();
    const done = act(queue, { session: undefined, editing, now });
    const moved = [...new Set([...(done.moved ?? []), ...settle(queue)])];
    const written: Written & { same: boolean } = {
      version: store?.queue.version() ?? 0,
      change: null,
      summary: `nothing was changed. It would have ${done.summary}`,
      moved,
      notes: done.notes ?? [],
      same: diffsOf(before, flat(queue)).length === 0,
    };
    if (done.order !== undefined) written.order = done.order;
    return written;
  };
  return store === undefined ? work() : store.snapshot(work);
}

/** Where the tasks of a draft would sit in the lane. */
export const commitPreview = (
  store: Store | undefined,
  facts: Facts,
  draft: string,
  where: { lane?: string; front?: boolean },
) =>
  previewOf(store, facts, (queue, writer) =>
    commitDraft(queue, writer, draft, where),
  );

const STEPS = ["top", "up", "down", "end"] as const satisfies Target[];

/** Where these tasks can be moved to from where they stand: the steps there, then the lanes and the Backlog. */
function targetsOf(queue: Queue, keys: readonly string[]): Target[] {
  const [first = ""] = keys;
  const from = placeOf(queue, first);
  // A task leaves its draft by a commit alone.
  if (from === undefined || from.kind === "draft") return [...STEPS];
  const isAside = from.kind === "backlog";
  const lanes = queue.lanes.filter((lane) => isAside || lane !== from.lane);
  return [
    ...STEPS,
    // Out of a lane it is the next one there; what was set aside goes behind what is planned.
    ...lanes.map(({ name }) => ({ lane: name ?? undefined, front: !isAside })),
    ...(isAside ? [] : (["backlog"] as const)),
  ];
}

/** What a move would bring along, and the order it would leave; `same` when it would change nothing. */
export const movePreview = (
  store: Store | undefined,
  facts: Facts,
  keys: readonly string[],
  to: Target,
) => previewOf(store, facts, (queue) => moveTasks(queue, keys, to));

/** Every place these tasks can be moved to from where they stand, each with what would come along. */
export function stepsOf(
  store: Store | undefined,
  facts: Facts,
  keys: readonly string[],
): { to: Target; moved: string[] }[] {
  return targetsOf(readQueue(store, facts), keys).flatMap((to) => {
    const { same, moved } = movePreview(store, facts, keys, to);
    return same ? [] : [{ to, moved }];
  });
}

interface Deleted {
  readonly version: number;
  readonly moved: string[];
  readonly beside: string | null;
}

/**
 * What goes to the Backlog when a lane is deleted, and the lane that shows what has begun in it:
 * `null` when it is the last, and the queue goes on without lanes.
 */
export function deletePreview(
  store: Store | undefined,
  facts: Facts,
  name: string,
): Deleted {
  let beside: string | null = null;
  const { version, moved } = previewOf(store, facts, (queue) => {
    beside = besideOf(queue, laneNamed(queue, name))?.name ?? null;
    return deleteLane(queue, name);
  });
  return { version, moved, beside };
}
