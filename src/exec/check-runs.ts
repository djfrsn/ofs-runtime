import type { EventOf, OfsEvent } from "./events.js";

/**
 * Whether the event is a check that ran. A `check.ran` with `passedBefore` counts an earlier pass
 * and ran nothing, so whoever counts runs leaves it out (docs/events.md).
 */
export function isCheckRun(event: OfsEvent): event is EventOf<"check.ran"> {
  return event.type === "check.ran" && event.payload.passedBefore === undefined;
}
