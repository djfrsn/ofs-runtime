/**
 * Where a review stands in its task: which review of the change this is, how often the stage may
 * be entered, and what the earlier reviews by the same stage found. Read from the task's event
 * log only (`output.accepted` of the review stage), never from a conversation.
 *
 * A reviewer starts every visit in a new session, so without this it cannot tell a first review
 * from a fourth, and a factory's rule about later reviews ("from the third review on, ask for
 * changes only for …") is one it cannot follow (decision 272).
 */
import { z } from "zod";
import { replacedCriteria } from "../exec/answerer.js";
import type { LooseEvent } from "./evidence.js";

/** Every review of a task is one of these, so a log says which of its stages are reviews. */
const REVIEW_EVENTS = new Set(["risk.computed", "review.skipped"]);

/** Most findings of one earlier review that are listed; the rest are counted. */
const MAX_LISTED = 30;
/** Longest description of an earlier finding, in characters. */
const MAX_DESCRIPTION = 500;

const Finding = z.object({
  file: z.string(),
  line: z.number(),
  severity: z.enum(["high", "medium", "low"]),
  description: z.string(),
  /** Absent in a review made before findings said it (`judge.ts`): what the finding blocked as, `none` for a note. */
  blocks: z.string().optional(),
  /** What kind of problem it is; absent in an older review and where a note was given none. */
  category: z.string().optional().catch(undefined),
});

const Accepted = z.object({
  visit: z.number(),
  outputs: z.object({
    verdict: z.enum(["approved", "changes_requested"]),
    findings: z.array(Finding).catch([]),
    /** Absent in a review made before reviews answered per criterion. */
    criteria: z
      .array(z.object({ id: z.string(), met: z.boolean() }))
      .optional()
      .catch(undefined),
    skipped: z.unknown().optional(),
  }),
});

export interface EarlierReview {
  visit: number;
  verdict: "approved" | "changes_requested";
  findings: z.infer<typeof Finding>[];
  /** The criteria it answered as not met; absent in a review made before reviews answered per criterion. */
  notMet?: string[];
  /** Present when an answer at a gate replaced the criteria after it: its ids name the earlier ones. */
  criteriaReplaced?: true;
}

export interface ReviewStanding {
  /** This entry of the stage, counted from 1. */
  visit: number;
  /** How many times the task may enter the stage (`x-ofs.maxVisits`). */
  maxVisits: number;
  /** How many entries the limit counts so far, when a round the target caused left some out. */
  towardLimit?: number;
  /** A person's retry let this entry past the limit, and no answer at the visit-limit gate. */
  afterRetry?: true;
  /** The reviews of earlier entries, oldest first; an entry skipped for low risk is not one. */
  earlier: EarlierReview[];
}

/**
 * The stages of the task that are review stages, in the order the log first names them. Every
 * review writes a `risk.computed`, and one the runtime skipped for low risk a `review.skipped`,
 * so the log alone says which stages they were — a reader of a task needs no factory for it.
 */
export function reviewStagesOf(events: readonly LooseEvent[]): string[] {
  const names = new Set<string>();
  for (const event of events)
    if (REVIEW_EVENTS.has(event.type) && event.stage !== undefined)
      names.add(event.stage);
  return [...names];
}

/**
 * The reviews a stage made in earlier entries, from the task's events in log order. Every entry
 * of a stage is its own run, so they are found by the stage's name and the entry's number, and
 * the last result of a number wins: when a scope is entered again and counts from 1 again, the
 * results of its current run are the later ones.
 */
export function earlierReviews(
  events: readonly LooseEvent[],
  stage: string,
  visit: number,
): EarlierReview[] {
  const byVisit = new Map<number, EarlierReview>();
  for (const event of events) {
    if (replacedCriteria(event) !== undefined)
      for (const made of byVisit.values()) made.criteriaReplaced = true;
    if (event.type !== "output.accepted" || event.stage !== stage) continue;
    const parsed = Accepted.safeParse(event.payload);
    if (!parsed.success) continue;
    const { outputs, visit: at } = parsed.data;
    if (at >= visit || outputs.skipped === true) continue;
    // The last accepted result of an entry is the one the task went on with.
    const review: EarlierReview = {
      visit: at,
      verdict: outputs.verdict,
      findings: outputs.findings,
    };
    if (outputs.criteria !== undefined)
      review.notMet = outputs.criteria.filter((c) => !c.met).map((c) => c.id);
    byVisit.set(at, review);
  }
  return [...byVisit.values()].toSorted((a, b) => a.visit - b.visit);
}

const oneLine = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > MAX_DESCRIPTION
    ? `${flat.slice(0, MAX_DESCRIPTION)}…`
    : flat;
};

/** Whether a finding blocked; "" for a review that does not say. */
function blockedText(blocks: string | undefined): string {
  if (blocks === undefined) return "";
  return blocks === "none" ? ", a note: did not block" : `, blocked: ${blocks}`;
}

/** What a review answered per criterion; "" for a review that does not say. */
function notMetText({ notMet, criteriaReplaced }: EarlierReview): string {
  if (criteriaReplaced) return "; made against criteria replaced since";
  if (notMet === undefined) return "";
  return notMet.length === 0
    ? "; every criterion met"
    : `; not met: ${notMet.join(", ")}`;
}

function reviewLines(review: EarlierReview, number: number): string[] {
  const lines = [
    `- Review ${number} (entry ${review.visit}): ${review.verdict}, ${review.findings.length} finding(s)${notMetText(review)}`,
  ];
  for (const f of review.findings.slice(0, MAX_LISTED))
    lines.push(
      `  - \`${f.file}:${f.line}\` (${f.severity}${blockedText(f.blocks)}): ${oneLine(f.description)}`,
    );
  if (review.findings.length > MAX_LISTED)
    lines.push(`  - and ${review.findings.length - MAX_LISTED} more`);
  return lines;
}

/** The section of the review prompt that says where the review stands. */
export function standingSection(standing: ReviewStanding): string[] {
  const { earlier, maxVisits, visit } = standing;
  const counted = standing.towardLimit ?? visit;
  const left =
    counted === visit
      ? ""
      : ` The limit counts ${counted} of them: the others were in rounds the target branch caused, or before the task was opened again.`;
  // An entry past the limit is one a person allowed, at the visit-limit gate or with a retry
  // (docs/execution.md). It is again the last the stage may count on: the limit itself never
  // changes (342).
  const by = standing.afterRetry
    ? "by a person's retry of the task"
    : "by a person at the visit-limit gate";
  const extra =
    counted > maxVisits
      ? ` This entry is one more than the limit allows, let through ${by}.`
      : "";
  const last =
    counted >= maxVisits ? " This is the last review this task may make." : "";
  const lines = [
    "## Where this review stands",
    `This is review ${earlier.length + 1} of this change in this task. The task may enter this stage ${maxVisits} time(s) and this is entry ${visit}.${left}${extra}${last} A task that goes past the limit of a stage does not go on by itself, and its work is not delivered unless a person lets it through.`,
  ];
  if (earlier.length === 0)
    lines.push("No earlier review of this change was made by this stage.");
  else {
    lines.push(
      "",
      "What the earlier reviews by this stage found. The change below is the change as it is now, after the author's work on them; a finding listed here may be fixed, and is a claim to check against the change, not a fact:",
    );
    earlier.forEach((review, i) => lines.push(...reviewLines(review, i + 1)));
  }
  return [...lines, ""];
}
