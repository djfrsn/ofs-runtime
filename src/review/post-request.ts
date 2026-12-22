/**
 * The one "create a review" request the posting step makes (docs/review.md): the commit the review
 * saw, the event the verdict asks for, one comment per finding on its file and line, and a body
 * that holds everything that could not be a comment.
 *
 * Every piece of text a model wrote — a finding's description, the file and line it names — goes
 * through the same escaping as the pull request's description (`src/deliver/escape.ts`), so a
 * finding cannot open a section, forge a link or notify a person on a public pull request.
 */
import { codeSpan, escapeAsCutLine, escapeAsLine } from "../deliver/escape.js";
import { DELIVER_WHY_MAX } from "../deliver/settings.js";
import type { DiffLines } from "./post-diff.js";

/** What GitHub is asked to do with the review. */
export type ReviewEvent = "APPROVE" | "REQUEST_CHANGES" | "COMMENT";

/** Why a verdict is posted as a comment review rather than as the event it asks for. */
export type CommentOnly =
  /** The posting identity is the one the delivery opened the pull request as. */
  | "same-identity"
  /** GitHub refused the event for that reason anyway. */
  | "refused";

/** One finding of the review result, as the stage's accepted outputs carry it. */
interface PostFinding {
  file: string;
  line: number;
  severity: "high" | "medium" | "low";
  description: string;
}

/** The review as the stage's outputs hold it. */
interface PostedReview {
  verdict: "approved" | "changes_requested";
  findings: PostFinding[];
  /** The runtime made no reviewer turn (low risk), with the reason it recorded. */
  skipped?: boolean | undefined;
  reason?: string | undefined;
}

/** One comment of the request: a finding on a line the diff holds. */
interface ReviewComment {
  path: string;
  line: number;
  side: "RIGHT";
  body: string;
}

/** The body of the request, exactly as it is sent. */
interface ReviewRequest {
  commit_id: string;
  event: ReviewEvent;
  body: string;
  comments: ReviewComment[];
}

/** The request of one posting, with how many findings went where. */
export interface BuiltReview {
  request: ReviewRequest;
  /** How many findings went as comments and how many into the body. */
  counts: { comments: number; inBody: number };
}

export interface PostRequestInput {
  review: PostedReview;
  /** The commit the review saw, which the delivery pushed. */
  commit: string;
  /** The lines a comment may name, from the diff the runtime read itself. */
  lines: DiffLines;
  /** Why the verdict is posted as a comment, when it is. */
  commentOnly?: CommentOnly | undefined;
  /** The identity the posting acts as and the one the delivery acted as, for the comment's reason. */
  identities: { posting: string; delivery: string };
  taskId: string;
  stage: string;
  /** Which entry of the stage this review is. */
  visit: number;
}

/**
 * Most characters of one finding's description in a posted review. The review on the pull request
 * is where a teammate reads the finding, so it is posted whole: the limit only keeps one runaway
 * description from filling a comment or the body, whose length GitHub limits, and a description
 * that is cut ends in a mark that says so. The findings listed in the body have no limit together.
 */
const POSTED_FINDING_MAX = 4000;

/** The heading the findings that are not in the diff are listed under. */
const OUTSIDE_HEADING =
  "## Findings on a file or line this pull request's diff does not hold";

/** The event a verdict asks for, before the one-identity rule is applied. */
function eventOf(verdict: PostedReview["verdict"]): ReviewEvent {
  return verdict === "approved" ? "APPROVE" : "REQUEST_CHANGES";
}

/** The verdict in the words a reader of a pull request sees. */
function verdictText(verdict: PostedReview["verdict"]): string {
  return verdict === "approved" ? "approved" : "changes requested";
}

/** One finding as a line of text: its severity, where it is and what it says. */
function findingLine(finding: PostFinding): string {
  return `**${finding.severity}** ${codeSpan(escapeAsLine(`${finding.file}:${finding.line}`, DELIVER_WHY_MAX))} — ${escapeAsCutLine(finding.description, POSTED_FINDING_MAX)}`;
}

/** One finding as the body of a comment on its own line of the diff. */
function commentBody(finding: PostFinding): string {
  return `**${finding.severity}** — ${escapeAsCutLine(finding.description, POSTED_FINDING_MAX)}`;
}

/** The first line of a comment review: the verdict it really is, and why it is a comment. */
function commentOnlyLine(input: PostRequestInput, why: CommentOnly): string {
  const { posting, delivery } = input.identities;
  const verdict = verdictText(input.review.verdict);
  const because =
    why === "same-identity"
      ? `this review is posted as ${posting} and the pull request was opened as ${delivery}`
      : `GitHub refused ${eventOf(input.review.verdict)} from ${posting}, the identity that opened the pull request`;
  return `**The verdict of this review is ${verdict}.** It is posted as a comment because ${because}, and GitHub does not accept "request changes" or "approve" from the identity that opened a pull request.`;
}

/** The sentence that says which review of the change this is and what it found. */
function headline(input: PostRequestInput): string {
  const { review, stage, visit, taskId } = input;
  const count = review.findings.length;
  return `Review of task ${taskId} by stage ${codeSpan(stage)} (entry ${visit}): ${verdictText(review.verdict)}, ${count} finding(s).`;
}

/** The findings a comment cannot be put on, listed under a heading that says so. */
function outsideSection(outside: readonly PostFinding[]): string[] {
  if (outside.length === 0) return [];
  return [
    OUTSIDE_HEADING,
    "GitHub accepts a comment only on a line the pull request's diff holds, so these findings are here and not on the files they name:",
    ...outside.map((f) => `- ${findingLine(f)}`),
  ];
}

/** The line a review the runtime skipped for low risk carries, so the body says there was no turn. */
function skippedLines(review: PostedReview): string[] {
  if (review.skipped !== true) return [];
  return [
    `The runtime made no reviewer turn for this entry: ${escapeAsLine(review.reason ?? "the change was rated low risk", DELIVER_WHY_MAX)}.`,
  ];
}

/**
 * The request the posting step sends. A finding whose file or line the diff does not hold is in
 * the body and is never a comment; a verdict that cannot be sent as its own event is sent as a
 * comment review whose first line says what the verdict was and why.
 */
export function reviewRequest(input: PostRequestInput): BuiltReview {
  const { review, lines } = input;
  const comments: ReviewComment[] = [];
  const outside: PostFinding[] = [];
  for (const finding of review.findings) {
    if (lines.holds(finding.file, finding.line)) {
      comments.push({
        path: finding.file,
        line: finding.line,
        side: "RIGHT",
        body: commentBody(finding),
      });
      continue;
    }
    outside.push(finding);
  }
  const why = input.commentOnly;
  const body = [
    ...(why === undefined ? [] : [commentOnlyLine(input, why)]),
    headline(input),
    ...skippedLines(review),
    ...outsideSection(outside),
  ].join("\n\n");
  return {
    request: {
      commit_id: input.commit,
      event: why === undefined ? eventOf(review.verdict) : "COMMENT",
      body,
      comments,
    },
    counts: { comments: comments.length, inBody: outside.length },
  };
}
