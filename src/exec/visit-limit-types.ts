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

/** The answers that gate takes, in the order a person sees them; `accept` only where it may. */
export const VISIT_LIMIT_ANSWERS = ["accept", "again", "stop"] as const;

export type VisitLimitAnswer = (typeof VISIT_LIMIT_ANSWERS)[number];

/** Why a delivery sends the task back, for the person at the gate. */
export interface DeliveryReturn {
  /** The failed check, or that the target conflicts with the work, as one clause. */
  reason: string;
  /** The files that conflict with the target, at most `SYNC_FILES_MAX`; absent for a failure. */
  files?: string[];
  /** How many files conflict, when more than the list holds. */
  fileCount?: number;
}

/**
 * The entry that was about to be made when its stage reached a limit, by an edge or by the return
 * of a delivery (`x-ofs.deliver.rework`): everything the gate shows a person, and everything the
 * runtime needs to make it after the answer. It is kept in the task's position while the gate is
 * open and in the `gate.opened` event.
 */
export interface PendingLimitEdge {
  /** The stage the task leaves, or `start` when the edge leaves a scope's `start`. */
  from: string;
  /** The stage that reached its limit: the edge's target. */
  to: string;
  /** The visit that would have been, over every entry of the stage. */
  visit: number;
  /** How many entries the limit would count with this one, when that is fewer than `visit`. */
  towardLimit?: number;
  /** The limit itself (`x-ofs.maxVisits`), which the gate never changes. */
  maxVisits: number;
  /**
   * The bound of the rounds the target caused (`x-ofs.maxTargetRounds`), when the stage reached
   * that one.
   */
  maxTargetRounds?: number;
  /**
   * The forward edge of the limited stage (`x-ofs.atVisitLimit.accept`): a stage, or `end`. Absent
   * when nobody may accept the work: a delivery sent it back, or the target conflicts with it.
   */
  accept?: string;
  /**
   * How the edge was chosen: `limit` never, since a gate is not opened at a gate's own edge. Absent
   * when no edge leads to the stage but the return of a delivery (`sentBack`).
   */
  choice?: EdgeChoice;
  /** The edges the choice was made from (`[{ to, when? }]`, the full list); empty for a return. */
  options: EdgeOption[];
  /** Why the delivery `from` sent the task back; absent for an edge. */
  sentBack?: DeliveryReturn;
}

/**
 * What `edge.chosen` says about the answer that let its edge be taken, and `gate.resumed` about
 * the one that let a delivery's return go on.
 */
export interface VisitLimitEdgePayload {
  /** The answer the gate was given: `accept` or `again` (`stop` fails the task). */
  answer: VisitLimitAnswer;
  /** The stage that had reached its limit. */
  stage: string;
  visit: number;
  maxVisits: number;
}
