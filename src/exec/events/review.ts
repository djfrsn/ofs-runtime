/** Payloads of the events of the review policy: the risk tier and the reviewer (`docs/events.md`). */
import type { ReviewIndependence, RiskTier } from "../event-payloads.js";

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
  /** The reviewer chosen for a review stage's visit, and how independent it is of the author. */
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
  };
  /** Low risk: no reviewer turn; the stage completes with a synthetic result. */
  "review.skipped": { visit: number; tier: RiskTier; reason: string };
}
