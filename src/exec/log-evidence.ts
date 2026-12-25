/**
 * The text of other tasks' logs in the request of a task a loop started (docs/improve.md,
 * "Loops that start tasks") or of a task that proposes an improvement, and what keeps it on this
 * machine. The task an approved proposal started is held to the lines its proposal was made from
 * (`task.from_proposal`). A watch marks every line it takes
 * from the log with `MARK`; everything that goes from such a task to its pull request is held against those
 * lines (`heldIn`, `withoutLogText`). Pure functions over the task's own events: nothing else is
 * kept, so a task resumed or delivered again is held to the same.
 *
 * Text is compared by its letters and digits alone, so a changed quote, case or line break hides
 * nothing. A match is a whole line of the log of at least `LINE` of them, wherever it stands in the
 * text, or `RUN` of them in a row: shorter pieces are words two tasks share by chance. The name of a
 * file and a single word are no match by themselves, since a change may have to use them; with the
 * words around them they are (`BESIDE`). A paraphrase is not found.
 */
import { fieldsOf, textOf } from "../numbers/payload.js";

/** One event as this module reads it; an event of the log and one of a step not stored yet fit. */
interface LogEvent {
  type: string;
  stage?: string;
  payload: unknown;
}

/** What stands in front of each line of log text in the request. */
const MARK = "  > ";
const RUN = 24;
const LINE = 12;
/** How many letters and digits of a run stand beside a name: fewer are the end of any other word. */
const BESIDE = 6;
/** A name: a path, a file with its ending, or one word as long as a run. */
const NAME =
  /[\w@.-]+(?:\/[\w@.-]+)+|[\w@.-]+\.[a-z]\w{0,4}\b|[\p{L}\p{N}_]{24,}/gu;

const REMOVED = "[text of another task's log, kept on this machine]";

/** The text with each line marked as text of the log. */
export const marked = (text: string): string =>
  text
    .split(/\r\n?|\n/)
    .map((line) => `${MARK}${line}`)
    .join("\n");

/** Letters and digits only, in lower case; a character written as an entity is no letter. */
const plain = (text: string): string =>
  text
    .replace(/&#?\w+;/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** What of the log the request of a task holds, ready to compare with; undefined for none. */
export interface LogText {
  /** The marked lines, plain: those that are more than one name or word, `LINE` or longer. */
  lines: ReadonlySet<string>;
  /** Every `RUN` characters in a row of those lines, with `BESIDE` or more outside a name. */
  runs: ReadonlySet<string>;
}

/** The runs of a line that are more than a name in it. */
function runsOf(line: string): string[] {
  let text = "";
  /** For each character of `text`, how many before it stand outside a name. */
  const outside = [0];
  const add = (part: string, step: number): void => {
    const own = plain(part);
    for (let i = 0; i < own.length; i += 1)
      outside.push((outside.at(-1) ?? 0) + step);
    text += own;
  };
  let from = 0;
  for (const name of line.matchAll(NAME)) {
    add(line.slice(from, name.index), 1);
    add(name[0], 0);
    from = name.index + name[0].length;
  }
  add(line.slice(from), 1);
  const runs: string[] = [];
  for (let i = 0; i + RUN <= text.length; i += 1)
    if ((outside[i + RUN] ?? 0) - (outside[i] ?? 0) >= BESIDE)
      runs.push(text.slice(i, i + RUN));
  return runs;
}

/** The payload of the task's first event of a type; undefined when it has none. */
function payloadOf(
  events: readonly LogEvent[],
  type: string,
): ReturnType<typeof fieldsOf> | undefined {
  const event = events.find((e) => e.type === type);
  return event === undefined ? undefined : fieldsOf(event.payload);
}

/** The text that holds the marked lines of a task; undefined for a task that was given none. */
function markedText(events: readonly LogEvent[]): string | undefined {
  const from = payloadOf(events, "task.from_proposal");
  if (from !== undefined) return textOf(from["log"]) ?? "";
  const created = payloadOf(events, "task.created") ?? {};
  const given =
    fieldsOf(created["trigger"])["evidence"] !== undefined ||
    payloadOf(events, "improvement.asked") !== undefined;
  return given ? (textOf(created["request"]) ?? "") : undefined;
}

/** The marked lines of a proposing task: what the task an approval starts is held to. */
export function markedLines(events: readonly LogEvent[]): string {
  return (markedText(events) ?? "")
    .split("\n")
    .filter((line) => line.startsWith(MARK))
    .join("\n");
}

/** The log text a task was given, or its proposal was; undefined for every other task. */
export function logTextOf(events: readonly LogEvent[]): LogText | undefined {
  const text = markedText(events);
  if (text === undefined) return undefined;
  const lines = new Set<string>();
  const runs = new Set<string>();
  for (const raw of text.split("\n")) {
    if (!raw.startsWith(MARK)) continue;
    const line = raw.slice(MARK.length);
    const words = line.replace(NAME, " name ").match(/[\p{L}\p{N}_]+/gu) ?? [];
    if (words.length < 2) continue;
    if (plain(line).length >= LINE) lines.add(plain(line));
    for (const run of runsOf(line)) runs.add(run);
  }
  return { lines, runs };
}

/** Whether `text` holds a whole line of the log, or a run of one. */
function holds(log: LogText, text: string): boolean {
  const own = plain(text);
  for (const line of log.lines) if (own.includes(line)) return true;
  for (let i = 0; i + RUN <= own.length; i += 1)
    if (log.runs.has(own.slice(i, i + RUN))) return true;
  return false;
}

/** The first line of `text` that holds text of the log, or a word for one that spans lines. */
export function heldIn(log: LogText, text: string): string | undefined {
  const line = text.split("\n").find((one) => holds(log, one));
  if (line !== undefined) return line.trim();
  return holds(log, text) ? "text that runs over several lines" : undefined;
}

/** `text` with each line that holds text of the log replaced by a note that says so. */
export function withoutLogText(log: LogText | undefined, text: string): string {
  if (log === undefined) return text;
  const kept = text
    .split("\n")
    .map((line) => (heldIn(log, line) === undefined ? line : REMOVED))
    .join("\n");
  return heldIn(log, kept) === undefined ? kept : REMOVED;
}

/**
 * The task's events without the text of other tasks' logs: what may leave the machine. The marked
 * lines are left out of its request, as is each line a person put there when they changed one.
 */
export function publicEvents(events: readonly LogEvent[]): readonly LogEvent[] {
  const log = logTextOf(events);
  if (log === undefined) return events;
  return events.map((event) => {
    if (event.type === "task.from_proposal") {
      const { proposal } = fieldsOf(event.payload);
      return { ...event, payload: { proposal } };
    }
    if (event.type !== "task.created") return event;
    const payload = fieldsOf(event.payload);
    const request = (textOf(payload["request"]) ?? "")
      .split("\n")
      .filter((line) => !line.startsWith(MARK))
      .join("\n");
    const said = withoutLogText(log, request);
    return { ...event, payload: { ...payload, request: said } };
  });
}
