/**
 * The lines the text log shows for the queue of heavy commands, and the reader that says whether
 * a task waits for a slot right now. Kept apart from `log.ts` and `records.ts`, which are at
 * their size limits.
 */
import type { OfsEvent } from "./events.js";
import type { TaskSlotWait } from "./queue-types.js";
import { TERMINAL_STATUSES, type Store, type TaskRecord } from "./store.js";

/** The event types that decide whether a task waits for a slot. */
const SLOT_LOG_TYPES = ["slot.waiting", "slot.taken"] as const;

/** How long a wait was, in words a person reads. */
function waited(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 120 ? `${seconds}s` : `${Math.round(seconds / 60)} min`;
}

/** What the one-line log says a slot was waited for; a trace holds no times, so it says none. */
function how(ms: number, deterministic: boolean): string {
  return deterministic ? "a wait" : waited(ms);
}

/** The queue events, for `renderLogText` (one of its describers). */
export function describeQueueEvent(
  e: OfsEvent,
  labels: { deterministic: boolean },
): string | undefined {
  switch (e.type) {
    case "slot.waiting": {
      const hold = e.payload.longHold;
      const held =
        hold === undefined
          ? ""
          : `; a slot has been held for ${how(hold.heldMs, labels.deterministic)} by ${hold.label}`;
      return `${e.payload.what} waits for a slot of the ${e.payload.queue} queue (${e.payload.ahead} ahead, limit ${e.payload.limit})${held}`;
    }
    case "slot.taken":
      return `${e.payload.what} got a slot of the ${e.payload.queue} queue after ${how(e.payload.waitedMs, labels.deterministic)}`;
    default:
      return undefined;
  }
}

/** One sentence for a person: what waits, in which queue, and how many are ahead. */
function slotWaitMessage(
  what: string,
  queue: string,
  ahead: number,
  limit: number,
): string {
  return `${what} waits for a slot of the ${queue} queue (${ahead} ahead, ${limit} at a time): no command of this task is running`;
}

/**
 * Whether the task waits for a slot right now, from its log alone: its newest event is a
 * `slot.waiting`. A later event means the command started, or the step was done again.
 */
export function taskSlotWait(
  store: Store,
  task: TaskRecord,
): TaskSlotWait | undefined {
  if (TERMINAL_STATUSES.includes(task.status)) return undefined;
  const events = store.eventsOf(task.id, SLOT_LOG_TYPES);
  const last = events[events.length - 1];
  if (last === undefined || last.type !== "slot.waiting") return undefined;
  if (
    store.rawTaskEvents(task.id, { afterSeq: last.seq, limit: 1 }).length > 0
  ) {
    return undefined;
  }
  const { queue, ahead, limit, what } = last.payload;
  return {
    queue,
    ahead,
    limit,
    what,
    since: last.time,
    message: slotWaitMessage(what, queue, ahead, limit),
  };
}
