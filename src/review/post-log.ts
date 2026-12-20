/**
 * One line per posted-review event for the text log (`ofs log`), kept out of `src/exec/log.ts` so
 * that file stays small. The identity is named by name and nothing of its token is ever printed.
 */
import type { OfsEvent } from "../exec/events.js";

/** The identity the posting acted as, when it was not the machine's own sign-in. */
function as(payload: { identity?: string }): string {
  return payload.identity === undefined ? "" : ` as ${payload.identity}`;
}

/** Why a verdict went up as a comment review rather than as the event it asks for. */
function why(payload: { commentOnly?: string }): string {
  if (payload.commentOnly === undefined) return "";
  return payload.commentOnly === "same-identity"
    ? " (a comment: the posting identity opened the pull request)"
    : " (a comment: GitHub refused the verdict's own event)";
}

/** The review the runtime posted on the pull request, or the one it could not post. */
export function describePostReviewEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "review.posted":
      return `review posted${as(e.payload)} on pull request #${e.payload.number}: ${e.payload.event} for ${e.payload.verdict}, ${e.payload.comments} comment(s) and ${e.payload.inBody} finding(s) in the body${why(e.payload)} (${e.payload.url})`;
    case "review.post_failed":
      return `review not posted (${e.payload.cause}): ${e.payload.reason}`;
    default:
      return undefined;
  }
}
