/**
 * The place of a queued task among those of its factory, in the order the runner takes them
 * (`src/runtime/give-slots.ts`): the ones that go first by their automation, then as they were
 * created. Where the factory's queue decides whose turn it is (docs/queue.md) there is no such order:
 * the next slot goes to a lane, by what runs when it frees.
 */
import { labelsOf } from "../../../deliver/state.js";
import type { TaskRecord } from "../../../exec/store.js";
import { isInUse } from "../../../queue/load.js";
import { fieldsOf, queueOf } from "../../../queue/model.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { goesFirst } from "../../../runtime/slot-request.js";
import { titleOf, type UiContext } from "../context.js";
import type { TaskQueueView, TaskTold } from "./told-types.js";

/** Nothing for a task that is not queued, or whose place cannot be said. */
export function queuePlace(
  ctx: UiContext,
  entry: RegisteredFactory,
  task: TaskRecord,
): Pick<TaskTold, "queue"> {
  if (task.status !== "queued") return {};
  const store = ctx.home.store(entry);
  if (isInUse(queueOf(fieldsOf(store.queue.fields())))) return {};
  const queued = store.listTasks({ status: "queued" });
  const urgent = new Set(
    queued.filter(({ id }) => goesFirst(store, id)).map(({ id }) => id),
  );
  const order = [
    ...queued.filter(({ id }) => urgent.has(id)),
    ...queued.filter(({ id }) => !urgent.has(id)),
  ];
  const at = order.findIndex(({ id }) => id === task.id);
  const [first] = order;
  // It began between the two reads.
  if (at === -1 || first === undefined) return {};
  const view: TaskQueueView = { position: at + 1, of: order.length };
  if (at > 0)
    view.first = {
      id: first.id,
      title: titleOf(first.request),
      ...labelsOf(ctx.index(entry).task(first.id)),
    };
  return { queue: view };
}
