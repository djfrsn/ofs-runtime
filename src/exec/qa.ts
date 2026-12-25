/**
 * What was found in a task's change after it was merged, read back from its log (`qa.recorded`,
 * docs/events.md) and put into words. `qa-write.ts` writes it.
 */
import { actorText } from "./actor.js";
import { answererText } from "./answerer.js";
import type { OfsEvent, PayloadMap } from "./events.js";
import type { QaFinding } from "./events/qa.js";
import { quote } from "./finally-log.js";
import type { Store } from "./store.js";

/** One check as every reader carries it: its event's payload, and when it was recorded. */
export type QaCheck = PayloadMap["qa.recorded"] & { at: string };

/**
 * The checks of a task in the order of their numbers, each as the last record of its number says
 * it: a correction takes the place of what it corrects, and the log keeps both.
 */
export function qaChecks(store: Store, taskId: string): QaCheck[] {
  const checks = new Map<number, QaCheck>();
  for (const event of store.eventsOf(taskId, ["qa.recorded"]))
    checks.set(event.payload.cycle, { ...event.payload, at: event.time });
  return [...checks.values()];
}

/** The checks as the field of the task's detail; no field for a task nobody checked. */
export function taskQa(store: Store, taskId: string): { qa?: QaCheck[] } {
  const qa = qaChecks(store, taskId);
  return qa.length === 0 ? {} : { qa };
}

const UNSORTED = "not sorted yet";

/** What the reviewer had said of it, as recorded; nothing is claimed where nobody said. */
const REVIEW = {
  blocked: "the review had blocked on it",
  noted: "the review had noted it",
  silent: "the review had said nothing of it",
};

function reviewText({ review, severity, category }: QaFinding): string {
  if (review !== undefined) return REVIEW[review];
  return severity === undefined && category === undefined
    ? UNSORTED
    : "not compared";
}

function causeText({ cause = "said", before }: QaFinding): string {
  const since = before?.slice(0, 12);
  if (cause === "first-red")
    return `first-red: a test is green at ${since} and red from this task's commit on`;
  if (cause === "reproduced")
    return `reproduced: the same steps pass at ${since} and fail with this task's commit`;
  return "said";
}

const indented = (text: string, by: string) => text.split("\n").join(`\n${by}`);

function findingLines(finding: QaFinding): string[] {
  const { severity, category, what, shown, file, line } = finding;
  const at = line === undefined ? file : `${file}:${line}`;
  return [
    `  - ${indented(what, "    ")}`,
    `    severity: ${severity ?? UNSORTED}; category: ${category ?? UNSORTED}`,
    ...(shown === undefined
      ? []
      : [`    shown by: ${indented(shown, "    ")}`]),
    ...(at === undefined ? [] : [`    at: ${at}`]),
    `    review: ${reviewText(finding)}`,
    `    cause: ${causeText(finding)}`,
  ];
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Who recorded it, and by which way. */
const whoText = ({
  actor,
  by,
  delegate,
  channel,
}: PayloadMap["qa.recorded"]) =>
  actor === undefined
    ? `${answererText(by, delegate)} via ${channel}`
    : actorText(actor);

/** `cycle 1 returned by sam (person) via cli, 2 findings`. */
export function qaText(check: PayloadMap["qa.recorded"]): string {
  const { cycle, result, findings, replaces, fix } = check;
  return [
    `cycle ${cycle} ${result} by ${whoText(check)}${replaces === undefined ? "" : " (corrected)"}`,
    ...(findings.length === 0 ? [] : [count(findings.length, "finding")]),
    ...(fix === undefined ? [] : [`task ${fix} started for it`]),
  ].join(", ");
}

/** A check with all that was recorded of it, as `ofs qa <task>` prints it. */
export function qaLines(check: QaCheck): string[] {
  const { commit, run, note, findings } = check;
  const more = [
    ...(commit === undefined ? [] : [`commit ${commit.slice(0, 12)}`]),
    ...(run === undefined ? [] : [`run ${run}`]),
  ];
  return [
    `${qaText(check)}, at ${check.at}${more.length === 0 ? "" : ` (${more.join(", ")})`}`,
    ...(note === undefined ? [] : [`  note: ${indented(note, "    ")}`]),
    ...findings.flatMap(findingLines),
  ];
}

/** The one line `ofs show` has for a task's checks; empty for a task nobody checked. */
export function qaLine(
  taskId: string,
  checks: readonly QaCheck[] | undefined,
): string {
  const last = checks?.at(-1);
  if (checks === undefined || last === undefined) return "";
  const [first] = last.findings;
  const what = first === undefined ? "" : `: ${quote(first.what)}`;
  const which = checks.length === 1 ? "" : `${checks.length} times, last `;
  return `  checked after the merge: ${which}${qaText(last)}, at ${last.at}${what} (all of it: ofs qa ${taskId})\n`;
}

/** A check's line in the text log; undefined for every other event. */
export function describeQaEvent(e: OfsEvent): string | undefined {
  if (e.type !== "qa.recorded") return undefined;
  const whats = e.payload.findings.map(({ what }) => quote(what)).join("; ");
  return `checked after the merge: ${qaText(e.payload)}${whats === "" ? "" : `: ${whats}`}`;
}
