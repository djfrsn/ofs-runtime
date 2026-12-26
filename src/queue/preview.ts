/**
 * What a change of the queue would do, worked out on the queue as it is by the function that would
 * make it. Nothing is written: who asks shows it before it is done (`ofs queue … --dry-run`, the
 * control room's commit window and its menu for a move).
 */
import type { Store } from "../exec/store.js";
import { commitDraft } from "./drafts.js";
import { type Done, moveTasks, type Target, type Writer } from "./edits.js";
import type { Facts } from "./facts.js";
import { diffsOf, flat, type Queue } from "./model.js";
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

/** The steps these tasks can take where they stand, each with what would come along. */
export const stepsOf = (
  store: Store | undefined,
  facts: Facts,
  keys: readonly string[],
) =>
  STEPS.flatMap((to) => {
    const { same, moved } = previewOf(store, facts, (queue) =>
      moveTasks(queue, keys, to),
    );
    return same ? [] : [{ to, moved }];
  });
