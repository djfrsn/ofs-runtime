/**
 * The last section of a description, when the factory asks for it (`x-ofs.deliver.review: true`):
 * the outcome of the factory's own review, read from the log of the task's review stage
 * (docs/delivery.md, docs/review.md). Off by default.
 */
import { earlierReviews, type EarlierReview } from "../review/rounds.js";
import { escapeAsLine } from "./escape.js";
import { DELIVER_WHY_MAX } from "./settings.js";
import type { LogEvent } from "./test-plan.js";

/** Every review of a task is one of these, so a log says which of its stages are reviews. */
const REVIEW_EVENTS = new Set(["risk.computed", "review.skipped"]);

/** The stages of the task that are reviews, in the order the log first names them. */
function reviewStages(events: readonly LogEvent[]): string[] {
  const names = new Set<string>();
  for (const event of events)
    if (REVIEW_EVENTS.has(event.type) && event.stage !== undefined)
      names.add(event.stage);
  return [...names];
}

/** One finding on one line: the file and line it names, its severity and its text, escaped. */
function findingLines(review: EarlierReview): string[] {
  return review.findings.map(
    (f) =>
      `- ${f.severity}, ${escapeAsLine(`${f.file}:${f.line}`, DELIVER_WHY_MAX)}: ${escapeAsLine(f.description, DELIVER_WHY_MAX)}`,
  );
}

/** The reviews one review stage made in this task, oldest first. */
function reviewsOf(
  events: readonly LogEvent[],
  stage: string,
): EarlierReview[] {
  return earlierReviews(events, stage, Number.MAX_SAFE_INTEGER);
}

/** What one review stage's reviews say: the verdict, how many there were, what was found. */
function stageLines(
  events: readonly LogEvent[],
  stage: string,
  several: boolean,
): string[] {
  const reviews = reviewsOf(events, stage);
  const last = reviews.at(-1);
  const of = several ? ` of stage \`${stage}\`` : "";
  if (last === undefined)
    return [`No review${of} of this change is in the task's log.`];
  const found = findingLines(last);
  const lines = [
    `Verdict: ${last.verdict === "approved" ? "approved" : "changes requested"}, after ${reviews.length} review(s)${of}.`,
  ];
  if (found.length === 0)
    return [...lines, "The last review found nothing to report."];
  return [...lines, `What the last review found (${found.length}):`, ...found];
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
  const stages = reviewStages(events);
  if (stages.length === 0)
    return ["No review of this change is in the task's log."];
  return stages.flatMap((stage) =>
    stageLines(events, stage, stages.length > 1),
  );
}
