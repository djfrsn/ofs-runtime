/**
 * What a task's log says about its delivery: the pull request it delivered, and whether a
 * delivery started and never ended (the crash rule of docs/delivery.md).
 *
 * Read from the log, never from a table row: there is no cache column for a delivery
 * (decision 295), so nothing can say a task has a pull request that its events do not.
 */
import type { OfsEvent } from "../exec/events.js";
import type { TaskDelivery } from "./types.js";

/** The event types this module reads. */
export const DELIVER_LOG_TYPES = [
  "deliver.started",
  "deliver.pushed",
  "deliver.pull_request",
  "deliver.failed",
] as const;

/**
 * The ticket key of the task, from `task.created`: the key a person gave with `ofs run --ticket`
 * or the MCP tool `start_task`. It is checked against the pattern before the task exists, so a
 * log holds no key that does not fit; it is checked again where it is used.
 */
export function taskTicket(events: readonly OfsEvent[]): string | undefined {
  for (const event of events)
    if (event.type === "task.created") return event.payload.ticket;
  return undefined;
}

/** The pull request the task delivered, from the last `deliver.pull_request` of its log. */
export function taskDelivery(
  events: readonly OfsEvent[],
): TaskDelivery | undefined {
  let found: TaskDelivery | undefined;
  for (const event of events) {
    if (event.type !== "deliver.pull_request") continue;
    const p = event.payload;
    found = {
      url: p.url,
      number: p.number,
      base: p.base,
      head: p.head,
      commit: p.commit,
      draft: p.draft,
      action: p.action,
      at: event.time,
    };
  }
  return found;
}

/**
 * Whether the log holds a delivery that started and has no end: the process died between the
 * `deliver.started` and the events of the step. The next process delivers again, because the
 * push and the "find, then create or edit" are safe to repeat.
 */
export function deliveryStartedWithoutEnd(
  events: readonly OfsEvent[],
): boolean {
  let open = false;
  for (const event of events) {
    if (event.type === "deliver.started") open = true;
    else if (
      event.type === "deliver.pushed" ||
      event.type === "deliver.pull_request" ||
      event.type === "deliver.failed"
    )
      open = false;
  }
  return open;
}
