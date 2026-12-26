/**
 * The start of a queued task by the runner (docs/queue.md, "Which task starts").
 *
 * **Once.** It is done in the one transaction that creates the task, and only while the queue still has
 * it as it was read. So of two runners one starts it, and a pause, a move or a new text that came in
 * between is obeyed.
 */
import { isDeepStrictEqual } from "node:util";
import { RUNTIME_ACTOR } from "../exec/actor.js";
import { newEvent } from "../exec/events.js";
import type { QueueStart } from "../exec/events/queue.js";
import { rootRunId } from "../exec/ids.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { type LaneTurn, usedOf } from "../queue/choose.js";
import { documentText } from "../queue/documents.js";
import { tasksIn } from "../queue/facts.js";
import { whyNotStart } from "../queue/load.js";
import { diffsOf, flat, placeOf, type Queue } from "../queue/model.js";
import { checkAgain, sinceSection, timesOf } from "../queue/rests.js";
import { noteFacts } from "../queue/write.js";
import { startTask } from "./api.js";
import type { Desk, QueueLook } from "./queue-desk.js";
import type { Runtime } from "./runtime.js";

/** The queue has the task another way than it was read: it is looked at again. */
export class QueueChangedError extends Error {}

/** What of a queued task a started one is given. */
const given = (queue: Queue, key: string) => {
  const { title, request, criteria, documents, branch, rests } =
    queue.tasks.get(key) ?? {};
  return { title, request, criteria, documents, branch, rests };
};

/**
 * Starts a queued task, as `ofs run --detach` would with what the queue holds of it. It is awaited
 * by the runner's loop, as the task of a schedule is. Throws `QueueChangedError` when the queue
 * has it otherwise by now, and whatever refuses the task; then there is none.
 */
export async function startQueued(
  runtime: Runtime,
  { entry, store }: Desk,
  { queue, facts, load }: QueueLook,
  { turn, key }: { turn: LaneTurn; key: string },
): Promise<TaskRecord> {
  const task = queue.tasks.get(key);
  if (task === undefined) throw new QueueChangedError(key);
  const { lane, why, by } = turn;
  const start: QueueStart = {
    key,
    lane: lane.name,
    why,
    by,
    running: lane.running,
    slots: lane.slots,
    used: usedOf(load),
    total: load.total,
  };
  const { title, request, criteria, branch } = task;
  const times = timesOf(store.queue.fields());
  const again = checkAgain(queue, facts, times, key);
  const made = await startTask(runtime, {
    // The queue keeps the request as it was written.
    request: `${request}${sinceSection(task, again)}`,
    criteria,
    criteriaAsGiven: true,
    documents: task.documents.map((one) => ({
      name: one.name,
      content: documentText(store, one),
      source: one.name,
    })),
    targetBranch: branch ?? undefined,
    ticket: key,
    // A title that is too long for a name is left out, and never refuses the task.
    item: { title, request },
    actor: RUNTIME_ACTOR,
    detach: true,
    chosen: { entry },
    onCreated: (taskId) =>
      claim(store, { queue, facts, start, laneId: lane.id, taskId }),
  });
  const record = store.getTask(made.task.id);
  if (record === undefined) throw new Error(`no task ${made.task.id}`);
  return record;
}

/** The task created for a key, and what the queue said when it was chosen. */
interface Claim extends Pick<QueueLook, "queue" | "facts"> {
  start: QueueStart;
  laneId: string;
  taskId: string;
}

/**
 * Gives the queued task to the one just created for it, in the transaction that creates it. Throws,
 * so that there is none, when the queue would not start it as it was read.
 */
function claim(
  store: Store,
  { queue: read, facts: known, start, laneId, taskId }: Claim,
): void {
  const { key } = start;
  const facts = { ...known, ...tasksIn(store, taskId) };
  const queue = noteFacts({ store, facts });
  const place = placeOf(queue, key);
  const task = queue.tasks.get(key);
  if (
    task === undefined ||
    whyNotStart(queue, facts, key).is !== "ready" ||
    place?.kind !== "lane" ||
    place.lane.id !== laneId ||
    !isDeepStrictEqual(given(queue, key), given(read, key))
  )
    throw new QueueChangedError(`${key} was changed while it was started`);
  const before = flat(queue);
  queue.tasks.set(key, { ...task, state: "started", taskId, past: null });
  const { name } = place.lane;
  store.queue.add(
    {
      actor: RUNTIME_ACTOR,
      kind: "started",
      summary: `started ${key} as ${taskId}${name === null ? "" : ` from ${name}`}`,
      diffs: diffsOf(before, flat(queue)),
      aside: true,
      undoes: null,
    },
    store.now(),
  );
  store.append(taskId, [newEvent("queue.started", start)], {
    runId: rootRunId(taskId),
  });
}
