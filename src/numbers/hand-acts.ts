/** What one event says of a hand (`hands.ts` has the numbers, `task-numbers.ts` the fold). */
import { actorIn } from "../exec/actor.js";
import { INTERVENTION_KINDS } from "../exec/event-payloads.js";
import { textOf, type PayloadFields } from "./payload.js";

/** Whether the runtime itself did it (`task.resolved`, `task.cancelled`), and nobody else. */
export function byRuntime(payload: PayloadFields): boolean {
  return (
    textOf(payload["by"]) === "runtime" ||
    actorIn(payload["actor"])?.kind === "runtime"
  );
}

/**
 * What a `task.intervened` counts as: a note, a hand, or, for a kind this version does not know,
 * nothing.
 */
export function interventionCount(
  payload: PayloadFields,
): "hands" | "notes" | undefined {
  const kind = INTERVENTION_KINDS.find((one) => one === payload["kind"]);
  if (kind === undefined) return undefined;
  return kind === "note" ? "notes" : "hands";
}
