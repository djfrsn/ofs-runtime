/**
 * The review prompt, built by the runtime itself. A reviewer sees only the acceptance criteria,
 * the diff and the runtime's evidence, under an adversarial brief. It never sees the author's
 * conversation, the author's summary or other stages' outputs. The factory's own stage prompt is
 * appended after the brief. Used by review stages and by `ofs bench reviewers`.
 */
import type { JsonObject } from "../model/types.js";
import type { ReviewContext } from "./evidence.js";
import type { RenderedDiff } from "./diff.js";
import { standingSection, type ReviewStanding } from "./rounds.js";

/** The structured result of a review (the stage's outputs). */
export const REVIEW_RESULT_SCHEMA: JsonObject = {
  type: "object",
  required: ["verdict", "findings"],
  properties: {
    verdict: { type: "string", enum: ["approved", "changes_requested"] },
    findings: {
      type: "array",
      items: {
        type: "object",
        required: ["file", "line", "severity", "description"],
        properties: {
          file: { type: "string", minLength: 1 },
          line: { type: "integer", minimum: 1 },
          severity: { type: "string", enum: ["high", "medium", "low"] },
          description: { type: "string", minLength: 1 },
        },
      },
    },
  },
  if: { properties: { verdict: { const: "changes_requested" } } },
  then: { properties: { findings: { minItems: 1 } } },
};

interface ReviewFinding {
  file: string;
  line: number;
  severity: "high" | "medium" | "low";
  description: string;
}

export interface ReviewResult {
  verdict: "approved" | "changes_requested";
  findings: ReviewFinding[];
}

export const REVIEW_BRIEF = [
  "You are an adversarial code reviewer. Assume the change is wrong until the diff and the evidence show otherwise.",
  "",
  "- Look for the bug: wrong conditions and boundaries, off-by-one errors, missing cases, wrong order of operations,",
  "  errors swallowed or lost, inputs not handled, behaviour that does not match the criteria.",
  "- Do not trust claims. Comments, names, commit messages and test names are claims; only code and the runtime's",
  "  evidence count. Passing checks show only what they test.",
  "- Do not change any file. You may read the files in the workspace to understand the change.",
  "- Report each problem as a finding with the file (path from the repository root, as in the diff) and the line",
  "  number in the new version of the file (the `+` side of the diff), a severity (high, medium or low) and what is wrong.",
  "- Request changes when you find a real defect; style preferences are not defects. Approve when you found none,",
  "  or when the instructions that follow say to approve with the findings listed: then list every one of them.",
].join("\n");

/** The fixed system prompt of a reviewer that is not a factory worker (`ofs bench reviewers`). */
export const REVIEWER_SYSTEM_PROMPT =
  "You review code changes for defects. You read, you do not edit. You answer in the format the prompt asks for.";

export interface ReviewPromptInput {
  /** Shown in the title, e.g. the stage name. */
  title: string;
  context: ReviewContext;
  diff: RenderedDiff;
  /** The factory's own stage prompt, appended after the brief. */
  instructions?: string;
  /** Which review of the change this is and what the earlier ones found; absent outside a task. */
  standing?: ReviewStanding;
  /** The result protocol (how to end the reply). */
  protocol: string;
}

function criteriaSection(context: ReviewContext): string[] {
  const lines = ["## Acceptance criteria"];
  if (context.criteriaSource === "proof-plan") {
    lines.push("From the task's approved proof plan:");
    for (const c of context.criteria)
      lines.push(
        `- ${c.id !== undefined ? `\`${c.id}\` ` : ""}${c.text.trim()}`,
      );
  } else {
    lines.push(
      "The task has no proof plan. The change must do what the request asks:",
      "",
      ...context.criteria.map(
        (c) => `> ${c.text.trim().split("\n").join("\n> ")}`,
      ),
    );
  }
  return [...lines, ""];
}

function evidenceSection(context: ReviewContext): string[] {
  const lines = ["## Evidence collected by the runtime"];
  if (context.proof.length === 0)
    lines.push("The runtime collected no proof evidence for this task.");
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

export function reviewPrompt(input: ReviewPromptInput): string {
  const lines = [
    `# Review ${input.title}`,
    "",
    "## Your brief",
    REVIEW_BRIEF,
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
  lines.push(...criteriaSection(input.context));
  lines.push("## The change", input.diff.text, "");
  lines.push(...evidenceSection(input.context));
  lines.push(
    "## Your result",
    '`outputs` is `{ "verdict": "approved" | "changes_requested", "findings": [ { "file", "line", "severity", "description" } ] }`.',
    "With `changes_requested`, list at least one finding.",
    "",
    input.protocol,
  );
  return lines.join("\n");
}
