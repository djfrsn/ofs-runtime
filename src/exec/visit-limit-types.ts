/**
 * The runtime's own gate at a stage's visit limit (`x-ofs.atVisitLimit`, docs/execution.md):
 * the types its events and the executor's position are built from. A leaf module, like
 * `hold-types.ts`, so the event payloads and the position can both read it.
 */
import type { EdgeChoice, EdgeOption } from "./event-payloads.js";

/**
 * The gate the runtime opens when a stage reaches its visit limit. It is the runtime's own: no
 * factory declares a gate of this name (`x-ofs/gate-name-reserved`).
 */
export const VISIT_LIMIT_GATE = "visit-limit";

/** The answers that gate takes, in the order a person sees them. */
export const VISIT_LIMIT_ANSWERS = ["accept", "again", "stop"] as const;

export type VisitLimitAnswer = (typeof VISIT_LIMIT_ANSWERS)[number];

/**
 * The edge that was about to be taken when the stage it enters reached its limit: everything the
 * gate shows a person, and everything the runtime needs to take that edge after the answer. It is
 * kept in the task's position while the gate is open and in the `gate.opened` event.
 */
export interface PendingLimitEdge {
  /** The stage the edge leaves, or `start` when it leaves a scope's `start`. */
  from: string;
  /** The stage that reached its limit: the edge's target. */
  to: string;
  /** The visit that would have been: one more than `maxVisits` allows. */
  visit: number;
  /** The limit itself (`x-ofs.maxVisits`), which the gate never changes. */
  maxVisits: number;
  /** The forward edge of the limited stage (`x-ofs.atVisitLimit.accept`): a stage, or `end`. */
  accept: string;
  /** How the edge was chosen: `limit` never, since a gate is not opened at a gate's own edge. */
  choice: EdgeChoice;
  /** The edges the choice was made from (`[{ to, when? }]`, the full list). */
  options: EdgeOption[];
}

/** What `edge.chosen` says about the answer that let its edge be taken. */
export interface VisitLimitEdgePayload {
  /** The answer the gate was given: `accept` or `again` (`stop` fails the task). */
  answer: VisitLimitAnswer;
  /** The stage that had reached its limit. */
  stage: string;
  visit: number;
  maxVisits: number;
}
