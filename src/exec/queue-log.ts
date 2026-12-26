/** The words for a task that the factory's queue started, for `ofs show` and `ofs log`. */
import type { OfsEvent } from "./events.js";
import type { QueueStart } from "./events/queue.js";
import type { Store } from "./store.js";

const BY = {
  alone: "",
  longest: ", for the longest time",
  least: ", and used the least of its slots",
  place: ", and stands first among lanes alike",
} satisfies Record<QueueStart["by"], string>;

/** `lane Search: it was owed a slot (1 of 2 running)`. */
export function queueStartText(start: QueueStart): string {
  const { lane, why, by, running, slots, used, total } = start;
  const whose =
    why === "owed"
      ? `it was owed a slot${BY[by]}`
      : `it was lent a ${why === "reserved" ? "slot kept for other work" : "free slot"}${BY[by]}`;
  const from = lane === null ? "the queue" : `lane ${lane}`;
  return `${from}: ${whose} (${running} of its ${slots} running, ${used} of ${total} in the factory)`;
}

export function describeQueueEvent(e: OfsEvent): string | undefined {
  return e.type === "queue.started"
    ? `started by the queue as ${e.payload.key}, from ${queueStartText(e.payload)}`
    : undefined;
}

/** What a task's detail says of its start by the queue; nothing for a task started another way. */
export interface StartedByQueue {
  /** The queue of the factory started it: its key there, its lane and why it was the lane's turn. */
  queueStart?: QueueStart;
}

export function startedByQueue(store: Store, taskId: string): StartedByQueue {
  const [start] = store.eventsOf(taskId, ["queue.started"]);
  return start === undefined ? {} : { queueStart: start.payload };
}
