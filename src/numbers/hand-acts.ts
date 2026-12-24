/** What one event says of a hand (`hands.ts` has the numbers, `task-numbers.ts` the fold). */
import { actorIn } from "../exec/actor.js";
import {
  INTERVENTION_KINDS,
  type InterventionKind,
} from "../exec/event-payloads.js";
import { textOf, type PayloadFields } from "./payload.js";

/** Whether the runtime itself did it (`task.resolved`, `task.cancelled`), and nobody else. */
export function byRuntime(payload: PayloadFields): boolean {
  return (
    textOf(payload["by"]) === "runtime" ||
    actorIn(payload["actor"])?.kind === "runtime"
  );
}

/**
 * What a hand was: a kind of `task.intervened` other than a note, an answer at a `limit`, or a
 * task that was `retried` or `resolved`.
 */
export type HandKind =
  | Exclude<InterventionKind, "note">
  | "limit"
  | "retried"
  | "resolved";

/** What a change of mind was: work sent back at a gate, a cancel, or a message to a worker. */
export type MindKind = "rework" | "cancelled" | "message";

/** The kind of a `task.intervened`; undefined for one this version does not know. */
export const interventionKind = (
  payload: PayloadFields,
): InterventionKind | undefined =>
  INTERVENTION_KINDS.find((one) => one === payload["kind"]);
