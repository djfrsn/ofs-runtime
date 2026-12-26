/** Payloads of the events of the review policy: the risk tier and the reviewer (`docs/events.md`). */
import type {
  ReviewerReason,
  ReviewIndependence,
  RiskTier,
} from "../event-payloads.js";

export interface ReviewPayloadMap {
  // --- review policy (docs/review.md) ------------------------------------------------
  /** The risk tier of a review stage's visit: the maximum of the mechanical, declared and model tiers. */
  "risk.computed": {
    visit: number;
    tier: RiskTier;
    mechanicalTier: RiskTier;
    declaredTier: string | null;
    modelTier: string | null;
    reasons: string[];
  };
  /**
   * The reviewer chosen for a review stage's visit, and how independent it is of the author. A
   * second one for the same visit: that reviewer took the review over (docs/review.md).
   */
  "review.assigned": {
    visit: number;
    role: string;
    adapter: string;
    model: string;
    reasoningLevel?: string;
    /** The worker whose stage produced the change under review. */
    author: string;
    authorAdapter: string;
    authorModel: string;
    independence: ReviewIndependence;
    escalated: boolean;
    escalationMissing: boolean;
    /** The rules the review is judged by, as the SHA-256 of their text (`src/review/rules.ts`). */
    rules?: string;
    /** Why this one; absent with `candidates` where there was no other to choose. */
    why?: ReviewerReason;
    /** Who could have been chosen, this one included, in the order the role lists them. */
    candidates?: {
      adapter: string;
      model: string;
      independence: ReviewIndependence;
      /** ISO time at which the factory gave it its last review before this; absent when it never did. */
      lastReviewAt?: string;
      /** The usage limit its agent was at, and the ISO time of the next try. */
      limit?: { what: string; dueAt: string };
    }[];
  };
  /** Low risk: no reviewer turn; the stage completes with a synthetic result. */
  "review.skipped": { visit: number; tier: RiskTier; reason: string };
}
