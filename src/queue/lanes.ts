/** Adding, naming, ordering and deleting the lanes of a queue. */
import { type Done, laneNamed, listed, orderIn, tasksText } from "./edits.js";
import {
  BACKLOG,
  type Lane,
  newLane,
  type Queue,
  QueueError,
} from "./model.js";
import { move } from "./order.js";
import { settleSlots, share, slotForNewLane } from "./slots.js";

function checkedName(queue: Queue, name: string, own?: Lane): string {
  const trimmed = name.trim();
  if (trimmed === "") throw new QueueError("a lane needs a name");
  if (/[\r\n]/.test(trimmed))
    throw new QueueError("the name of a lane is one line");
  const same = trimmed.toLowerCase();
  if (same === "backlog")
    throw new QueueError("the Backlog is there already, and is no lane");
  if (
    queue.lanes.some(
      (lane) => lane !== own && lane.name?.toLowerCase() === same,
    )
  )
    throw new QueueError(`there is a lane ${trimmed} already`);
  return trimmed;
}

/** Adds a lane at the end. The pool of a queue without lanes becomes its first. */
export function addLane(queue: Queue, name: string, id: string): Done {
  const checked = checkedName(queue, name);
  const pool = queue.lanes.find((lane) => lane.name === null);
  if (pool === undefined) {
    const slots = slotForNewLane(queue);
    queue.lanes.push(newLane(id, { name: checked, slots }));
  } else {
    pool.name = checked;
    settleSlots(queue);
  }
  return { summary: `added the lane ${checked}` };
}

export function renameLane(queue: Queue, named: string, name: string): Done {
  const lane = laneNamed(queue, named);
  const old = lane.name;
  lane.name = checkedName(queue, name, lane);
  return { summary: `renamed the lane ${old} to ${lane.name}` };
}

export function orderLanes(queue: Queue, names: readonly string[]): Done {
  const lanes = names.map((name) => laneNamed(queue, name));
  if (
    new Set(lanes).size !== queue.lanes.length ||
    lanes.length !== queue.lanes.length
  )
    throw new QueueError(
      `name every lane once: ${listed(queue.lanes.flatMap((lane) => lane.name ?? []))}`,
    );
  queue.lanes = lanes;
  return { summary: `put the lanes in the order ${listed(names)}` };
}

/** The lane that shows what has begun in `lane` once that is deleted; none when it is the last. */
export function besideOf(queue: Queue, lane: Lane): Lane | undefined {
  const at = queue.lanes.indexOf(lane);
  return queue.lanes[at === 0 ? 1 : at - 1];
}

/**
 * Deletes a lane. What waits in it goes to the Backlog, with the tasks elsewhere that need it; what
 * has begun or ended is shown in the lane beside it. The last one leaves a pool with all slots.
 */
export function deleteLane(queue: Queue, named: string): Done {
  const lane = laneNamed(queue, named);
  const waiting = orderIn(queue, { kind: "lane", lane });
  const moved = move(queue, {
    keys: waiting,
    to: BACKLOG,
    at: queue.backlog.length,
  });
  const beside = besideOf(queue, lane);
  const name = lane.name;
  if (beside === undefined) {
    lane.name = null;
    lane.paused = false;
  } else {
    queue.lanes.splice(queue.lanes.indexOf(lane), 1);
    beside.tasks.push(...lane.tasks);
    share(queue);
    settleSlots(queue);
  }
  const gone = [...waiting, ...moved];
  return {
    summary: `deleted the lane ${name}${gone.length === 0 ? "" : `; ${tasksText(gone.length)} moved to the Backlog: ${listed(gone)}`}`,
    moved: queue.backlog.filter((key) => gone.includes(key)),
  };
}
