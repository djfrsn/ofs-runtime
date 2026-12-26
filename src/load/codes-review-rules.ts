/**
 * Diagnostic code of the file `x-ofs.review.rules` names, the rules a review is judged by
 * (docs/review.md). Part of the registry of diagnostic codes; see `codes.ts`.
 */
import type { CodeInfo } from "./code-info.js";

export const REVIEW_RULES_CODES = {
  "x-ofs/invalid-review-rules": {
    section: "x-ofs",
    by: "code",
    severity: "error",
    summary:
      "The rules file `x-ofs.review.rules` names does not exist or is outside the factory; or its front matter has no list `sendsBack`, another key, or an entry without `name` and `means`, with a name listed twice, one that is not letters, digits, `-` and `_`, or `none`, which marks a note.",
    postExpansion: true,
  },
} as const satisfies Record<string, CodeInfo>;
