/** Payload of the event of the factory's queue: that it started a task (docs/queue.md). */
export interface QueueStart {
  /** The key of the task in the queue, which is the ticket of this one. */
  key: string;
  /** The lane it stood in; `null` in a queue without lanes. */
  lane: string | null;
  /**
   * `owed`: the lane ran fewer tasks than its slots. `lent`: no lane was owed a slot, and this one
   * had a ready task. `reserved`: lent as well, and the slot is one kept for other work that did not use it.
   */
  why: "owed" | "lent" | "reserved";
  /**
   * What put the lane before the others: only it had a ready task (`alone`), it was owed a slot the
   * `longest`, it used the `least` of its slots, or it stands before one that was like it (`place`).
   */
  by: "alone" | "longest" | "least" | "place";
  /** The tasks of the lane that held a slot then, without this one, and the lane's slots. */
  running: number;
  slots: number;
  /** The slots of the factory in use then, without this one, and its number. */
  used: number;
  total: number;
}

export interface QueuePayloadMap {
  /** Written with `task.created`, in the same transaction. */
  "queue.started": QueueStart;
}
