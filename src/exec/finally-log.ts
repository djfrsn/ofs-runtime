import type { EventType, OfsEvent, TaskStatusValue } from "./events.js";

/** The ends a task can reach; `x-ofs.finally` runs after each of them. */
export type TaskEnd = Extract<
  TaskStatusValue,
  "completed" | "failed" | "cancelled"
>;

/** The end a task's log last reached, and the event that recorded it. */
export interface EndRecord {
  end: TaskEnd;
  /** Sequence number of the event of that end: which end a step's run belongs to. */
  seq: number;
  reason: string;
}

/**
 * The end the task is at now, or undefined when it is not at one: the last end event of the log,
 * unless a `task.retried` came after it (the task left that end and may reach another).
 */
export function lastEnd(events: readonly OfsEvent[]): EndRecord | undefined {
  let record: EndRecord | undefined;
  for (const event of events) {
    if (event.type === "task.retried") record = undefined;
    else if (event.type === "task.completed")
      record = { end: "completed", seq: event.seq, reason: "" };
    else if (event.type === "task.failed")
      record = { end: "failed", seq: event.seq, reason: event.payload.reason };
    else if (event.type === "task.cancelled")
      record = {
        end: "cancelled",
        seq: event.seq,
        reason: event.payload.reason,
      };
  }
  return record;
}

/**
 * The event types `lastEnd` and `stepStates` read. A caller that only asks whether steps are
 * owed takes these from the log by type (`Store.eventsOf`) instead of the whole log: every
 * process that looks at the factory asks it for every finished task.
 */
export const FINALLY_LOG_TYPES: readonly EventType[] = [
  "task.completed",
  "task.failed",
  "task.cancelled",
  "task.retried",
  "finally.started",
  "finally.ended",
];
