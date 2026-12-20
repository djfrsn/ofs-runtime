/**
 * Diagnostic codes of `x-ofs.postReview`, the step that posts a review on the task's pull request
 * (docs/review.md). Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const POST_REVIEW_CODES = {
  "x-ofs/post-review-without-review": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.postReview` on a stage that is not a review stage: only a review has a verdict and findings to post.",
    postExpansion: true,
  },
  "x-ofs/post-review-without-delivery": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "`x-ofs.postReview` in a factory where no stage that declares `x-ofs.deliver` can have run before that review stage: a review is posted on the task's pull request, so one has to exist.",
    postExpansion: true,
  },
} as const satisfies Record<string, CodeInfo>;
