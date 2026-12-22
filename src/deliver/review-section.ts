/**
 * The last section of a description, when the factory asks for it (`x-ofs.deliver.review: true`):
 * the outcome of the factory's own review, read from the log of the task's review stage
 * (docs/delivery.md, docs/review.md). Off by default.
 *
 * What was found and what was fixed: the verdict, how many reviews there were, the findings of
 * every review before the last one line each, and what the last review found. A finding of an
 * earlier review is called fixed only where the log shows it — the next review by the same stage
 * does not list it again (decision 312).
 */
import {
  earlierReviews,
  reviewStagesOf,
  type EarlierReview,
} from "../review/rounds.js";
import { escapeAsCutLine, escapeAsLine } from "./escape.js";
import { DELIVER_FINDING_MAX, DELIVER_WHY_MAX } from "./settings.js";
import type { LogEvent } from "./test-plan.js";

/** Most lines the findings of the earlier reviews of one stage take; the rest are counted. */
const MAX_EARLIER_LINES = 30;

/** One finding of an earlier review, as the log carries it. */
type Finding = EarlierReview["findings"][number];

/** The file, line, severity and text of one finding, escaped. */
function findingText(f: Finding): string {
  return `${f.severity}, ${escapeAsLine(`${f.file}:${f.line}`, DELIVER_WHY_MAX)}: ${escapeAsCutLine(f.description, DELIVER_FINDING_MAX)}`;
}

/**
 * The findings of the last review, one line each: the file and line a finding names, its severity
 * and its text, escaped. A review says of each finding whether it blocked
 * (docs/review.md), and then the blocking ones and the notes are listed apart.
 */
function findingLines(review: EarlierReview): string[] {
  const line = (f: Finding): string => `- ${findingText(f)}`;
  if (!review.findings.some((f) => f.blocks !== undefined))
    return review.findings.map(line);
  const notes = review.findings.filter((f) => f.blocks === "none");
  const blocking = review.findings.filter((f) => f.blocks !== "none");
  return [
    ...(blocking.length > 0 ? [`Blocking (${blocking.length}):`] : []),
    ...blocking.map(line),
    ...(notes.length > 0
      ? [`Notes, which did not block (${notes.length}):`]
      : []),
    ...notes.map(line),
  ];
}

/**
 * Whether the next review by the same stage lists the same finding again: the same file, the
 * same line and the same severity. That is the only thing the log carries about a finding's
 * identity, so it is the rule the section uses.
 */
function listedAgain(
  finding: Finding,
  next: EarlierReview | undefined,
): boolean {
  if (next === undefined) return false;
  return next.findings.some(
    (f) =>
      f.file === finding.file &&
      f.line === finding.line &&
      f.severity === finding.severity,
  );
}

/**
 * The findings of the reviews before the last, one line each, marked as raised in that review and
 * said to be fixed only where the next review no longer lists them.
 */
function earlierLines(reviews: readonly EarlierReview[]): string[] {
  const lines: string[] = [];
  let dropped = 0;
  reviews.slice(0, -1).forEach((review, index) => {
    const next = reviews[index + 1];
    for (const finding of review.findings) {
      if (lines.length >= MAX_EARLIER_LINES) {
        dropped += 1;
        continue;
      }
      const what = listedAgain(finding, next)
        ? `raised again in review ${index + 2}`
        : `fixed (review ${index + 2} did not list it again)`;
      lines.push(
        `- raised in review ${index + 1}: ${findingText(finding)} — ${what}`,
      );
    }
  });
  if (lines.length === 0) return [];
  const head = `What the reviews before the last found (${lines.length + dropped}):`;
  if (dropped > 0) lines.push(`- and ${dropped} more`);
  return [head, ...lines];
}

/** What one review stage's reviews say: the verdict, how many there were, what was found. */
function stageLines(
  events: readonly LogEvent[],
  stage: string,
  several: boolean,
): string[] {
  const reviews = earlierReviews(events, stage, Number.MAX_SAFE_INTEGER);
  const last = reviews.at(-1);
  const of = several ? ` of stage \`${stage}\`` : "";
  if (last === undefined)
    return [`No review${of} of this change is in the task's log.`];
  const found = last.findings.length === 0 ? [] : findingLines(last);
  const lines = [
    `Verdict: ${last.verdict === "approved" ? "approved" : "changes requested"}, after ${reviews.length} review(s)${of}.`,
    ...earlierLines(reviews),
  ];
  if (found.length === 0)
    return [...lines, "The last review found nothing to report."];
  return [
    ...lines,
    `What the last review found (${last.findings.length}):`,
    ...found,
  ];
}

/**
 * The review section of the description, or undefined when the factory did not ask for one. The
 * section is there even when the log holds no review, and says so: a reader who was promised the
 * factory's own verdict learns that there is none rather than nothing.
 */
export function reviewSection(
  events: readonly LogEvent[],
  asked: boolean,
): string[] | undefined {
  if (!asked) return undefined;
  const stages = reviewStagesOf(events);
  if (stages.length === 0)
    return ["No review of this change is in the task's log."];
  return stages.flatMap((stage) =>
    stageLines(events, stage, stages.length > 1),
  );
}
