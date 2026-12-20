/**
 * The one `gh api` call that creates the review on the pull request, and what the log is read for
 * before it (docs/review.md).
 *
 * `gh pr review` posts one body only, so the comments go through `gh api`. The request is handed
 * over in a file (`--input`), so no text a model wrote is ever part of a command line, and the
 * endpoint is built from the repository the task's log names — never from the checkout's git
 * configuration, which an agent can write.
 */
import { z } from "zod";
import { tail, withoutCredentials } from "../deliver/programs.js";
import type { RunTool } from "../deliver/target.js";
import { GITHUB_HOST } from "../identity/config.js";
import type { ActingIdentity } from "../identity/tokens.js";
import type { OfsEvent } from "../exec/events.js";
import type { Json } from "../model/types.js";
import { parseCheckoutKey } from "../registry/remote.js";
import type { BuiltReview, CommentOnly } from "./post-request.js";
import type { PostReviewCause, ReviewPostedPayload } from "./post-types.js";

/** Why a step of a posting could not be done. */
export interface PostProblem {
  cause: PostReviewCause;
  reason: string;
  /** The pull request the review would have gone on, when the log named one. */
  number?: number;
}

/** A step of a posting that produced `T`, or the problem that stopped it. */
export type PostStep<T> = T | { problem: PostProblem };

/** The pull request the task delivered, as the posting needs it. */
export interface DeliveredPullRequest {
  number: number;
  /** The commit the delivery pushed: the commit the review saw. */
  commit: string;
  /** The identity the delivery's `gh` acted as, when it named one. */
  identity?: string;
  /** Host of the remote, as the delivery's own events record it. */
  host?: string;
}

/** The posting as it was made: what `review.posted` says about it, without the visit. */
export interface SentReview {
  posted: Omit<ReviewPostedPayload, "visit" | "verdict" | "identity">;
}

/**
 * The pull request of the task, from the last `deliver.pull_request` of its log, with the host the
 * delivery recorded. Read from the log and from no table row: there is no cache column for a
 * delivery (decision 295).
 */
export function deliveredPullRequest(
  events: readonly OfsEvent[],
): DeliveredPullRequest | undefined {
  let found: DeliveredPullRequest | undefined;
  let host: string | undefined;
  for (const event of events) {
    if (event.type === "deliver.started") host = event.payload.host;
    if (event.type !== "deliver.pull_request") continue;
    const p = event.payload;
    found = { number: p.number, commit: p.commit };
    if (p.identity !== undefined) found.identity = p.identity;
  }
  if (found !== undefined && host !== undefined) found.host = host;
  return found;
}

const Finding = z.object({
  file: z.string().min(1),
  line: z.number().int(),
  severity: z.enum(["high", "medium", "low"]),
  description: z.string(),
});

const Result = z.object({
  verdict: z.enum(["approved", "changes_requested"]),
  findings: z.array(Finding).catch([]),
  skipped: z.boolean().optional(),
  reason: z.string().optional(),
});

/** The review the stage's outputs hold, or undefined when they are not a review result. */
export function postedReview(
  outputs: Json,
): z.output<typeof Result> | undefined {
  const parsed = Result.safeParse(outputs);
  return parsed.success ? parsed.data : undefined;
}

/** What `gh api` prints for a review it created. Anything else in the answer is ignored. */
const Created = z.looseObject({
  id: z.number(),
  html_url: z.string().optional(),
});

/** How GitHub says that an identity cannot approve or request changes on its own pull request. */
const OWN_PULL_REQUEST =
  /own pull request|can ?not (?:approve|request changes)/i;

export interface SendInput {
  gh: string;
  /** The task's worktree: where `gh` runs. */
  dir: string;
  /** `owner/name` (with the forge when declared) of the repository, from the task's log. */
  repository: string;
  host?: string | undefined;
  pr: DeliveredPullRequest;
  built: BuiltReview;
  /** Why the verdict is already sent as a comment, when the two names said so. */
  commentOnly?: CommentOnly | undefined;
  identity: ActingIdentity;
  /**
   * Writes the request where only the runtime and `gh` read it, and gives back its path. The
   * `suffix` names the file of a second request, so the one that was refused is still on disk.
   */
  write: (text: string, suffix?: string) => string;
  run: RunTool;
}

/** The API path of the review: built from the repository the log names, never from the checkout. */
function endpoint(repository: string, number: number): string {
  const key = parseCheckoutKey(repository);
  const path = key === undefined ? repository : `${key.owner}/${key.name}`;
  return `repos/${path}/pulls/${number}/reviews`;
}

/** The arguments of the one call: a POST of the request file to that endpoint. */
function apiArgs(input: SendInput, file: string): string[] {
  const host =
    input.host === undefined || input.host === GITHUB_HOST
      ? []
      : ["--hostname", input.host];
  return [
    "api",
    ...host,
    "--method",
    "POST",
    endpoint(input.repository, input.pr.number),
    "--input",
    file,
  ];
}

/** What one run of `gh api` ended as. */
type Call =
  | { review: z.output<typeof Created> }
  | { cause: PostReviewCause; failed: string; refused: boolean };

/** One run of `gh api` with the request as a file: the created review, or why it failed. */
async function callOnce(
  input: SendInput,
  request: BuiltReview["request"],
  suffix?: string,
): Promise<Call> {
  const file = input.write(`${JSON.stringify(request, null, 2)}\n`, suffix);
  const result = await input.run(input.gh, apiArgs(input, file), input.dir);
  const output = `${result.stdout}\n${result.stderr}`;
  if (result.code !== 0) {
    return {
      cause: "gh-failed",
      failed: tail(output),
      refused: OWN_PULL_REQUEST.test(output),
    };
  }
  try {
    return { review: Created.parse(JSON.parse(result.stdout.trim())) };
  } catch {
    return {
      cause: "bad-answer",
      failed: tail(output),
      refused: false,
    };
  }
}

/** The payload of a created review, with every URL stripped of a credential. */
function created(
  input: SendInput,
  review: z.output<typeof Created>,
  built: BuiltReview,
  commentOnly: CommentOnly | undefined,
): SentReview {
  const posted: SentReview["posted"] = {
    reviewId: review.id,
    url: withoutCredentials(review.html_url ?? ""),
    event: built.request.event,
    comments: built.counts.comments,
    inBody: built.counts.inBody,
    number: input.pr.number,
    commit: input.pr.commit,
  };
  if (commentOnly !== undefined) posted.commentOnly = commentOnly;
  return { posted };
}

/** A failed call as the posting's problem. */
function failed(
  input: SendInput,
  call: Extract<Call, { failed: string }>,
  what: string,
): PostStep<never> {
  return {
    problem: {
      cause: call.cause,
      reason: `${what} on pull request #${input.pr.number}: ${call.failed}`,
      number: input.pr.number,
    },
  };
}

/**
 * Sends the review. When GitHub refuses the event because the posting identity opened the pull
 * request — which the runtime decides from the two names before the request, so this is the case
 * the factory's own names did not tell it about — the comment form is sent **once** and the event
 * says why (decision 357).
 */
export async function sendReview(
  input: SendInput,
): Promise<PostStep<SentReview>> {
  const first = await callOnce(input, input.built.request);
  if ("review" in first)
    return created(input, first.review, input.built, input.commentOnly);
  if (!first.refused || input.built.request.event === "COMMENT")
    return failed(input, first, "gh api could not create the review");
  const asComment = {
    ...input.built,
    request: { ...input.built.request, event: "COMMENT" as const },
  };
  const again = await callOnce(input, asComment.request, "-comment");
  if ("review" in again)
    return created(input, again.review, asComment, "refused");
  return failed(
    input,
    again,
    `gh api refused ${input.built.request.event} from ${input.identity.name}, and the comment form failed too,`,
  );
}
