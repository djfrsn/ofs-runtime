import { placeOf } from "../model/place.js";
import type { EventOf, OfsEvent } from "./events.js";

/**
 * Whether the event is a check that ran. A `check.ran` with `passedBefore` counts an earlier pass
 * and ran nothing, so whoever counts runs leaves it out (docs/events.md).
 */
export function isCheckRun(event: OfsEvent): event is EventOf<"check.ran"> {
  return event.type === "check.ran" && event.payload.passedBefore === undefined;
}

/** One run of a check, with the place it ran at. */
export interface CheckRunPlace {
  /** The id of its `check.ran`, and that event's number in the task's log. */
  event: string;
  seq: number;
  stage?: string;
  visit: number;
  attempt: number;
  name: string;
  passed: boolean;
  place: string;
}

/** Every check that ran among `events`, in log order. */
export function checkRunPlaces(events: readonly OfsEvent[]): CheckRunPlace[] {
  return events.filter(isCheckRun).map(({ id, seq, stage, payload }) => ({
    event: id,
    seq,
    ...(stage !== undefined && { stage }),
    visit: payload.visit,
    attempt: payload.attempt,
    name: payload.name,
    passed: payload.passed,
    place: placeOf(payload),
  }));
}
