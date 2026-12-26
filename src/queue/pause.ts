/** Pausing and resuming the queue, a lane or a task, and putting back a task that failed or was cancelled. */
import {
  type Done,
  hasEnded,
  laneNamed,
  taskNamed,
  type Writer,
} from "./edits.js";
import { type Queue, QueueError } from "./model.js";

/** Whether a task that ended starts again is no agent's to say. */
export const forPerson = (key: string): QueueError =>
  new QueueError(
    `whether ${key} starts again is for a person to say, as with ofs retry`,
  );

/** Queues a task again that failed or was cancelled, where it stands: it may start once more, or when it is resumed. */
export function putBack(queue: Queue, key: string): Done {
  const task = taskNamed(queue, key);
  if (!hasEnded(task))
    throw new QueueError(
      `${key} did not fail and was not cancelled, so there is nothing to put back`,
    );
  queue.tasks.set(key, { ...task, state: "queued", taskId: null });
  const then = task.paused
    ? "it is paused, and can start again once it is resumed"
    : "it can start again";
  return { summary: `put ${key} back: ${then}`, task: key };
}

/**
 * Pauses or resumes a task. One that failed or was cancelled can be paused, so that it can be changed
 * before it starts again; a person's resume then puts it back.
 */
function pauseTask(
  queue: Queue,
  { session }: Writer,
  key: string,
  paused: boolean,
): Done {
  const word = paused ? "paused" : "resumed";
  const task = taskNamed(queue, key);
  const ended = hasEnded(task);
  if (task.state !== "queued" && !ended)
    throw new QueueError(
      `${key} is not a queued task that waits, so it cannot be ${word}`,
    );
  queue.tasks.set(key, { ...task, paused });
  if (!ended || paused) return { summary: `${word} ${key}` };
  if (!task.paused)
    throw new QueueError(
      `${key} is not paused: put it back with ofs queue put-back ${key}`,
    );
  if (session !== undefined) throw forPerson(key);
  return { ...putBack(queue, key), summary: `resumed ${key} and put it back` };
}

/** Pauses or resumes the whole queue, a lane or a task; the three are kept apart. */
export function pause(
  queue: Queue,
  writer: Writer,
  what: { lane?: string; task?: string },
  paused: boolean,
): Done {
  const word = paused ? "paused" : "resumed";
  if (what.task !== undefined)
    return pauseTask(queue, writer, what.task, paused);
  if (what.lane !== undefined) {
    const lane = laneNamed(queue, what.lane);
    lane.paused = paused;
    return { summary: `${word} the lane ${lane.name}` };
  }
  // What failed until now stops it no second time (`stop.ts`).
  if (queue.paused && !paused) queue.resumed = writer.now;
  queue.paused = paused;
  if (!paused) queue.stopped = null;
  return { summary: `${word} the queue` };
}
