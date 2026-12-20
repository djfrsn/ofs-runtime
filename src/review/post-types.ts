/**
 * The events of a review the runtime posted on a pull request, and of one it could not post
 * (docs/events.md, docs/review.md). Kept apart from `src/exec/events.ts` so that file stays small.
 *
 * No token is ever in one of these: a posting that acts as a named identity carries the identity's
 * **name** and nothing else of it, and every text built from the output of its one `gh` process
 * goes through the runtime's credential scrub first.
 */
import type { CommentOnly, ReviewEvent } from "./post-request.js";

/** Why a review could not be posted, as a reader can match on it (docs/review.md). */
export type PostReviewCause =
  /** The task's log holds no pull request: nothing was delivered before the review. */
  | "no-pull-request"
  /** The task has no single git worktree, so no diff can be read. */
  | "no-worktree"
  /** `git` or `gh` is not on the PATH of the commands the runtime runs. */
  | "git-missing"
  | "gh-missing"
  /** The diff of the delivered base and head could not be read. */
  | "diff-failed"
  /** The stage names an identity this machine does not declare. */
  | "unknown-identity"
  /** The identity is declared and its source gave no token. */
  | "identity-failed"
  /** `gh api` failed for another reason. */
  | "gh-failed"
  /** `gh api` answered something that is not the review it created. */
  | "bad-answer";

/** A review the runtime posted on the task's pull request. */
export interface ReviewPostedPayload {
  /** The entry of the review stage this review belongs to. */
  visit: number;
  /** The review's own id and address on the forge. */
  reviewId: number;
  url: string;
  /** The event that was sent, which is `COMMENT` when one identity opened and reviews. */
  event: ReviewEvent;
  /** The verdict of the review in the task, whatever event was sent. */
  verdict: "approved" | "changes_requested";
  /** Why the verdict was sent as a comment, when it was. */
  commentOnly?: CommentOnly;
  /** How many findings went as comments on their line, and how many into the review's body. */
  comments: number;
  inBody: number;
  /** The pull request and the commit the review saw. */
  number: number;
  commit: string;
  /** The identity the posting acted as, when it is not the reserved `default`. The name only. */
  identity?: string;
}

/**
 * A review the runtime could not post. The review in the task is the truth and the posting is a
 * copy, so this never fails the task, never changes the verdict and never changes the edge.
 */
export interface ReviewPostFailedPayload {
  visit: number;
  cause: PostReviewCause;
  /** One sentence for a person: what went wrong. Never a credential. */
  reason: string;
  /** The pull request the review would have gone on, when the log named one. */
  number?: number;
  /** The identity the posting would have acted as, when it is not the reserved `default`. */
  identity?: string;
}

/** The payloads of the events of this module (part of `PayloadMap`). */
export interface PostReviewPayloadMap {
  "review.posted": ReviewPostedPayload;
  "review.post_failed": ReviewPostFailedPayload;
}
