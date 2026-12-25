/** What one delivery step ended as, for the executor (docs/delivery.md). */
import type { NewEvent } from "../exec/events.js";
import type { DeliverNothingPayload } from "./types.js";

export interface DeliveryOutcome {
  events: NewEvent[];
  /**
   * Set when the delivery did not finish: the stage's attempt fails with this reason, or the task
   * when the error `lasts`, because a new try cannot change it (`lasting.ts`).
   */
  failed?: { reason: string; lasts: boolean };
  /**
   * The URL of the pull request this delivery opened or updated. The runtime adds it to the
   * delivering stage's outputs, so a later stage reads it from the log and not from `gh`
   * (docs/delivery.md).
   */
  pullRequest?: string;
  /** Set when there was nothing to deliver: no pull request, and no failure either. */
  nothing?: DeliverNothingPayload;
}
