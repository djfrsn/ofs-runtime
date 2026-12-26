/**
 * How often somebody stepped into a task, and whether one of them merged its work: folded with the
 * rest of a factory's index (`index-cache.ts`), so a list of thousands of tasks reads no log.
 */
import type { NumbersEvent } from "../../../numbers/index.js";
import { byRuntime, interventionKind } from "../../../numbers/hand-acts.js";
import { fieldsOf } from "../../../numbers/payload.js";

export const STEP_IN_EVENT_TYPES: readonly string[] = [
  "task.intervened",
  "task.retried",
  "task.reopened",
  "task.cancelled",
  "task.paused",
  "task.resumed",
  "task.resolved",
];

export interface StepInFacts {
  /** Interventions that are no notes, and the retries, reopenings, cancels, pauses, stops, resumes and resolutions of anyone but the runtime. */
  count: number;
  /** When the last merge was recorded; a retry or a reopening after it starts the work again. */
  mergedAt?: string;
}

/** Counts one event; an event of another type, a note, and one of the runtime's own change nothing. */
export function foldStepIn(
  all: Map<string, StepInFacts>,
  taskId: string,
  event: Pick<NumbersEvent, "type" | "payload" | "time">,
): void {
  if (!STEP_IN_EVENT_TYPES.includes(event.type)) return;
  const payload = fieldsOf(event.payload);
  const kind = interventionKind(payload);
  const counted =
    event.type === "task.intervened"
      ? kind !== undefined && kind !== "note"
      : !byRuntime(payload);
  if (!counted) return;
  const facts = all.get(taskId) ?? { count: 0 };
  facts.count += 1;
  if (payload["kind"] === "merge") facts.mergedAt = event.time;
  if (event.type === "task.retried" || event.type === "task.reopened")
    delete facts.mergedAt;
  all.set(taskId, facts);
}
