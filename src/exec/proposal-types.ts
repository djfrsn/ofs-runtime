/**
 * The event of acceptance criteria a worker proposed for a task that was started without any
 * (`x-ofs.proposeCriteria` on a stage, docs/review.md). The shape only: `proposal.ts` writes it
 * and `answerer.ts` reads it back.
 */
import type { CriterionOp, TaskCriterion } from "./event-payloads.js";

export interface ProposalPayloadMap {
  /**
   * A stage's turn proposed the task's criteria. The envelope says who: the worker, its adapter
   * and its model. With a `gate` they are in force once an answer in `approve` is given there;
   * without one (`approval: none`) they are in force from this event on.
   */
  "criteria.proposed": {
    visit: number;
    /** The proposed list with its ids. Empty when the worker returned no valid list. */
    criteria: TaskCriterion[];
    /** How the list came from the one on the table before it, as on `gate.answered`. */
    criteriaOps: CriterionOp[];
    /** The role the proposing worker declares (`x-role`), when it declares one. */
    role?: string;
    /** The gate of the stage that approves the list, and its approving answers. */
    gate?: string;
    approve?: string[];
    /** Why the list is empty: the reason the worker's last result was refused. */
    problem?: string;
  };
}
