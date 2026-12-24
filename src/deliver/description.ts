/**
 * The description of the pull request the runtime opens: one module builds the whole body, so
 * there is one place that decides what a reader of a pull request sees (decision 251,
 * docs/delivery.md). The same form at creation and at every update.
 *
 * Summary; the ticket line, only when the task has a ticket; the stacked-on line, only when the
 * pull request is in a stack; Approach, with Key functions; Test plan; and, only when the factory
 * asks for it, a last section Review. The summary, the approach
 * and the key functions' reasons are the delivering stage's own words, escaped (`escape.ts`).
 * Everything else — the boxes of the test plan, every link, the review — is the runtime's own,
 * from what it ran, read or checked itself.
 */
import { escapeForDescription, escapeAsLine } from "./escape.js";
import { fileLink, type CheckedKeyFunction } from "./key-functions.js";
import {
  DELIVER_APPROACH_MAX,
  DELIVER_SUMMARY_MAX,
  DELIVER_WHY_MAX,
} from "./settings.js";
import type { PlanLine } from "./test-plan.js";
import { DEFAULT_TASK_TAG } from "./tracker.js";

/** The description of one delivery, as the runtime knows it when it writes the body. */
export interface DeliveryDescription {
  taskId: string;
  /** What changed and why, as the delivering stage wrote it. */
  summary: string;
  /** How to read the change, as the delivering stage wrote it. */
  approach: string;
  /** The entries the runtime found in the delivered commit, with their lines. */
  keyFunctions: readonly CheckedKeyFunction[];
  /** The commit the branch was pushed at: what every link points into. */
  commit: string;
  /** `host/owner/name` of the remote, when its URL is a forge URL; else no link is built. */
  repo?: string;
  /** The ticket line, built by `ticketLine`; absent when the task has no ticket. */
  ticket?: string;
  /**
   * The one line that says which pull request this one is stacked on, built from the log;
   * absent when it is in no stack (docs/delivery.md).
   */
  stackedOn?: string;
  /** One line per check and per criterion, from the runtime's log. */
  testPlan: readonly PlanLine[];
  /** The review section's lines; absent when the factory did not ask for one. */
  review?: readonly string[];
  /** The tag of the last line, `<tag>: <task id>`; absent for the default one. */
  taskTag?: string;
}

/** One key function: a link to its line at the delivered commit, or its place as text. */
function keyFunctionLine(
  entry: CheckedKeyFunction,
  description: DeliveryDescription,
): string {
  const where = `${entry.path}:${entry.line}`;
  const link = fileLink(
    description.repo,
    description.commit,
    entry.path,
    entry.line,
  );
  const place = link === undefined ? where : `[${where}](${link})`;
  const name = escapeAsLine(entry.name, DELIVER_WHY_MAX);
  return `- ${place} — ${name}: ${escapeAsLine(entry.why, DELIVER_WHY_MAX)}`;
}

/** The Approach section, with the key functions under it. */
function approachSection(description: DeliveryDescription): string[] {
  const lines = [
    "## Approach",
    escapeForDescription(description.approach, DELIVER_APPROACH_MAX),
  ];
  if (description.keyFunctions.length === 0) return lines;
  return [
    ...lines,
    "",
    "### Key functions",
    ...description.keyFunctions.map((entry) =>
      keyFunctionLine(entry, description),
    ),
  ];
}

/** The Test plan section: a box per line, ticked only by a passing result of the runtime's own. */
function testPlanSection(description: DeliveryDescription): string[] {
  const { testPlan } = description;
  if (testPlan.length === 0) {
    return [
      "## Test plan",
      "The runtime ran no check and proved no criterion on the delivered commit.",
    ];
  }
  return [
    "## Test plan",
    ...testPlan.map((line) => `- [${line.done ? "x" : " "}] ${line.text}`),
  ];
}

/**
 * Who wrote the description and which task it belongs to. The last line is a trailer: a forge can
 * take the description as the message of the commit it squashes a pull request into, and the runner
 * finds the task by that line (`src/runtime/found-work-git.ts`, D-task-tag-2).
 */
function footer(taskId: string, tag = DEFAULT_TASK_TAG): string {
  return `Written by the ofs runtime for task ${taskId}: the summary, the approach and the key functions are the delivering stage's own words; the test plan is the runtime's own record.\n\n${tag}: ${taskId}`;
}

/** The whole description of the pull request of a task. */
export function deliveryBody(description: DeliveryDescription): string {
  const sections = [
    [
      "## Summary",
      escapeForDescription(description.summary, DELIVER_SUMMARY_MAX),
    ],
    description.ticket === undefined ? [] : [description.ticket],
    description.stackedOn === undefined ? [] : [description.stackedOn],
    approachSection(description),
    testPlanSection(description),
    description.review === undefined
      ? []
      : ["## Review", ...description.review],
    [footer(description.taskId, description.taskTag)],
  ];
  return `${sections
    .filter((section) => section.length > 0)
    .map((section) => section.join("\n"))
    .join("\n\n")}\n`;
}
