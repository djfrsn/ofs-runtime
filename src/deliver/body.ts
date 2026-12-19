/**
 * The description of the pull request the runtime opens.
 *
 * One function builds the whole body from the task's record, so there is one place that decides
 * what a reader of a pull request sees. This part of patch 0.2.4 writes the plain description:
 * the summary the delivering stage returned, escaped, and one footer line that says the runtime
 * wrote it. Part 2 replaces this function with the description of decision 251 (the ticket, the
 * approach, the key functions and the test plan built from the log).
 */
import { DELIVER_SUMMARY_MAX, DELIVER_TITLE_MAX } from "./settings.js";

/** The task a description is written for, as the runtime knows it. */
export interface DeliveryRecord {
  taskId: string;
  /** The summary the delivering stage returned, as the agent wrote it. */
  summary: string;
}

/** A mention of a person: an at-sign that starts a word, followed by a name. */
const MENTION = /(^|[^\w@/])@([A-Za-z0-9])/g;

/** Text without the characters a renderer or a terminal acts on; a tab and a line break stay. */
function withoutControls(text: string): string {
  return [...text]
    .filter((ch) => {
      if (ch === "\n" || ch === "\t") return true;
      const code = ch.codePointAt(0) ?? 0;
      return code > 0x1f && code !== 0x7f;
    })
    .join("");
}

/**
 * Text an agent wrote, as it may appear in a description: no HTML tag (every `<` and `>` is
 * written as an entity, so Markdown renders the character and no tag), no mention of a person
 * (the at-sign of a mention is dropped, so nobody is notified by a task's summary), no control
 * character, and no more than the limit the stage's output schema already sets.
 */
export function escapeForDescription(text: string): string {
  return withoutControls(text.replace(/\r\n?/g, "\n"))
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(MENTION, "$1$2")
    .trim()
    .slice(0, DELIVER_SUMMARY_MAX);
}

/**
 * The pull request's title, from the title the stage returned: one line, no control character,
 * no mention of a person, and at most `DELIVER_TITLE_MAX` characters. It is an argument of
 * `gh`, never part of a command line, so nothing else has to be escaped in it.
 */
export function deliveryTitle(text: string): string {
  return withoutControls(text.replace(/\s+/g, " "))
    .replace(MENTION, "$1$2")
    .trim()
    .slice(0, DELIVER_TITLE_MAX);
}

/** The one line that says who wrote the description and which task it belongs to. */
function descriptionFooter(taskId: string): string {
  return `Written by the ofs runtime for task ${taskId}; the summary above is the delivering stage's own.`;
}

/** The whole description of the pull request of a task. */
export function deliveryBody(record: DeliveryRecord): string {
  return `${escapeForDescription(record.summary)}\n\n${descriptionFooter(record.taskId)}\n`;
}
