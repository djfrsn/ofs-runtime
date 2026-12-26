/**
 * The review prompt, built by the runtime itself. A reviewer sees only the acceptance criteria,
 * the diff and the runtime's evidence, under the brief of `judge.ts`. It never sees the author's
 * conversation, the author's summary or other stages' outputs, with two exceptions: the task's
 * open recorded decisions (`exec/decisions.ts`), listed as the author's words to be checked
 * against the criteria, and the answers given at the task's gates, each beside what an agent asked
 * there in the middle of its work, if one did (`answersForReview`). The factory's own stage prompt is appended after the brief. Used by review stages and by `ofs bench reviewers`.
 */
import { criteriaChangeText } from "../exec/answerer.js";
import { quoted } from "../exec/prompts.js";
import type { ReviewContext } from "./evidence.js";
import {
  reviewBrief,
  reviewResultLines,
  withCriterionIds,
  type ReviewRules,
} from "./judge.js";
import type { RenderedDiff } from "./diff.js";
import type { CriterionProof } from "./places.js";
import type { RepairDiff } from "./repair.js";
import { standingSection, type ReviewStanding } from "./rounds.js";
import { defaultReviewRules } from "./rules.js";

interface ReviewFinding {
  file: string;
  line: number;
  severity: "high" | "medium" | "low";
  description: string;
  /** What the finding blocks as, a name of the review's rules; `none` is a note. */
  blocks: string;
  /** What kind of problem it is; a note may have none. */
  category?: string;
}

export interface ReviewResult {
  /** As the runtime derived it from the answers below (`judge.ts`). */
  verdict: "approved" | "changes_requested";
  criteria: Array<
    { id: string; met: boolean; evidence: string } & CriterionProof
  >;
  findings: ReviewFinding[];
}

/** The fixed system prompt of a reviewer that is not a factory worker (`ofs bench reviewers`). */
export const REVIEWER_SYSTEM_PROMPT =
  "You review code changes against their acceptance criteria. You read, you do not edit. You answer in the format the prompt asks for.";

export interface ReviewPromptInput {
  /** Shown in the title, e.g. the stage name. */
  title: string;
  context: ReviewContext;
  diff: RenderedDiff;
  /** What the review is judged by. Default: the rules the runtime ships. */
  rules?: ReviewRules;
  /** The factory's own stage prompt, appended after the brief. */
  instructions?: string;
  /** Which review of the change this is and what the earlier ones found; absent outside a task. */
  standing?: ReviewStanding;
  /** The result protocol (how to end the reply). */
  protocol: string;
  /** From the second review on: the repair, shown before the whole change. */
  repair?: RepairDiff;
}

/**
 * Where the listed criteria come from: the request, or an answer at a gate. After such an answer
 * the list is the whole of what is in force, and a later review is told in one line what the
 * answers since the last review did to single criteria, by id: an id names the same criterion
 * for the whole task, so one that is not named there is as the last review saw it.
 */
function criteriaOrigin(context: ReviewContext): string {
  if (context.change === undefined) return "Given with the task's request:";
  const changed = `The criteria were ${criteriaChangeText(context.change)}`;
  const since = (context.sinceLastReview ?? []).map(
    (c) => `\`${c.id}\` ${c.what}`,
  );
  return since.length === 0
    ? `${changed}; these replace every one given before:`
    : `${changed}. Since the last review: ${since.join("; ")}. A criterion not named there is as that review saw it. These are all that are in force, and they replace every one given before:`;
}

function criteriaSection(context: ReviewContext): string[] {
  const lines = ["## Acceptance criteria"];
  if (context.criteriaSource === "proof-plan") {
    lines.push("From the task's approved proof plan:");
    for (const c of context.criteria)
      lines.push(
        `- ${c.id !== undefined ? `\`${c.id}\` ` : ""}${c.text.trim()}`,
      );
  } else if (context.criteriaSource === "request-criteria") {
    lines.push(criteriaOrigin(context));
    for (const c of context.criteria)
      lines.push(
        `- \`${c.id ?? "?"}\` ${c.text.trim().split("\n").join("\n  ")}`,
      );
    lines.push(
      "",
      "The request itself, as context for them:",
      "",
      `> ${(context.request ?? "").trim().split("\n").join("\n> ")}`,
    );
  } else {
    const [only] = context.criteria;
    lines.push(
      `The task was given no acceptance criteria and has no proof plan. The request itself is the one criterion, \`${only?.id ?? "request"}\`: the change does what the request asks.`,
      "",
      ...context.criteria.map(
        (c) => `> ${c.text.trim().split("\n").join("\n> ")}`,
      ),
    );
  }
  return [...lines, ""];
}

/**
 * The task's open recorded decisions and what a review does with them: nothing wider than the
 * brief. A task without any has no such section.
 */
function decisionsSection(context: ReviewContext): string[] {
  if (context.decisions === undefined) return [];
  return [
    "## Decisions the author recorded",
    "Where the request did not settle something, the author chose and recorded it. These are the author's words, not evidence.",
    ...context.decisions,
    "Check each against the acceptance criteria and the request. A decision that contradicts one of them is a finding against that criterion: name the decision's id in it. A decision they do not cover is not a finding by itself, and whether you would have chosen differently is not asked.",
    "",
  ];
}

/**
 * What was answered at the task's gates, from the event log: without it a review judges against
 * what was asked for before, and asks again for what was decided. A task without any has no such section.
 */
function answersSection(context: ReviewContext): string[] {
  if (context.answers === undefined) return [];
  const lines = [
    "## Decisions given at a gate",
    "The answers given at this task's gates, oldest first, as the runtime read them from the task's event log. An answer is a decision of a person, or of a delegate of one, and it stands: where it contradicts the request or a criterion given before it, the answer holds, and a later answer holds over an earlier one. A question is the words of an agent that asked in the middle of its work, and its answer settles it: do not ask for the same thing again.",
  ];
  for (const a of context.answers) {
    const choice = a.choice === undefined ? "" : ` \`${a.choice}\``;
    const at = `Gate \`${a.gate}\` of stage \`${a.stage}\`, gate id \`${a.gateId}\`.`;
    if (a.question === undefined) lines.push("", at);
    else lines.push("", `${at} The question:`, quoted(a.question.trim()), "");
    if (a.text === undefined)
      lines.push(
        `Answered${choice} by ${a.by} at ${a.at}, without a text: the answer itself decides, and where it accepts what the question recommends, the recommendation holds.`,
      );
    else
      lines.push(
        `Answered${choice} by ${a.by} at ${a.at}:`,
        quoted(a.text.trim()),
      );
  }
  return [...lines, ""];
}

function evidenceSection(context: ReviewContext): string[] {
  const lines = ["## Evidence collected by the runtime"];
  if (context.proof.length === 0)
    lines.push(
      `The runtime collected no proof evidence for ${context.change === undefined ? "this task" : "these criteria"}.`,
    );
  else {
    lines.push("Proof evidence per criterion:");
    for (const p of context.proof)
      lines.push(
        `- \`${p.criterionId}\` (${p.proofType}): ${p.status}${p.summary ? `: ${p.summary.trim()}` : ""}`,
      );
  }
  if (context.checks.length === 0)
    lines.push("No check command ran in this task.");
  else {
    lines.push(
      "Check commands the runtime ran (latest result of each; only the exit code counts):",
    );
    for (const c of context.checks) {
      const result = c.passed
        ? "passed"
        : c.timedOut
          ? "timed out"
          : `failed (exit ${c.exitCode ?? "none"})`;
      lines.push(
        `- stage \`${c.stage}\`, check \`${c.name}\` (\`${c.command}\`): ${result}`,
      );
    }
  }
  return [...lines, ""];
}

/** The change under review: in a later review the repair first, then the whole change. */
function changeSection(input: ReviewPromptInput): string[] {
  const { repair } = input;
  if (repair === undefined) return ["## The change", input.diff.text, ""];
  const first =
    repair.diff === undefined
      ? [
          `What changed since review ${repair.review} cannot be shown: ${repair.unavailable ?? "unknown reason"}. Below is the whole change; find the repair in it from the earlier findings.`,
        ]
      : [
          `### Changed since review ${repair.review}`,
          "The repair: what the author committed after that review. This is what you review.",
          repair.diff.text,
        ];
  return [
    "## The change",
    ...first,
    "",
    "### The whole change",
    "For reference: everything the task changed, the repair included.",
    input.diff.text,
    "",
  ];
}

export function reviewPrompt(input: ReviewPromptInput): string {
  const context = withCriterionIds(input.context);
  const rules = input.rules ?? defaultReviewRules();
  const lines = [
    `# Review ${input.title}`,
    "",
    "## Your brief",
    reviewBrief(rules),
    "",
  ];
  if (input.instructions !== undefined && input.instructions.trim() !== "") {
    lines.push(
      "## Additional instructions from the factory",
      input.instructions.trim(),
      "",
    );
  }
  // After the factory's instructions, which may have a rule by the number of the review.
  if (input.standing !== undefined)
    lines.push(...standingSection(input.standing));
  lines.push(...criteriaSection(context), ...decisionsSection(context));
  lines.push(...answersSection(context));
  lines.push(...changeSection(input));
  lines.push(...evidenceSection(context));
  lines.push("## Your result", ...reviewResultLines(rules), "", input.protocol);
  return lines.join("\n");
}
