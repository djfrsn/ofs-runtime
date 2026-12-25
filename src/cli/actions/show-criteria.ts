/** The acceptance criteria of a task and its reviewer as `ofs show` prints them. */
import { CRITERIA_EVENTS, criteriaChangeText } from "../../exec/answerer.js";
import type { Store } from "../../exec/store.js";
import { choiceWords } from "../../review/assigned-words.js";
import type { TaskDetail } from "../../runtime/read.js";

/** The reviewer of the task's last review and why it was chosen; empty where there was no choice. */
export function reviewerLine(store: Store, taskId: string): string {
  const last = store.eventsOf(taskId, ["review.assigned"]).at(-1);
  if (last?.type !== "review.assigned") return "";
  const why = choiceWords(last.payload);
  const { adapter, model } = last.payload;
  return why === undefined ? "" : `  reviewer: ${adapter}/${model} (${why})\n`;
}

/** Most places of one criterion that are printed; the rest are counted. */
const MAX_PLACES = 3;

/**
 * One line for each criterion the last review named places for, or said that nothing shows, by
 * the criterion's id. None for a review that says neither, and none once an answer replaced the
 * criteria. The control room's reader is loaded only for a task that has criteria.
 */
export async function reviewLines(
  store: Store,
  taskId: string,
): Promise<Map<string, string>> {
  const { lastReview } = await import("../../ui/server/api/evidence.js");
  const review = lastReview(
    store.eventsOf(taskId, [...CRITERIA_EVENTS, "output.accepted"]),
  );
  const lines = new Map<string, string>();
  if (review === undefined || review.criteriaReplaced) return lines;
  for (const { id, met, places = [], shown } of review.answers) {
    if (places.length === 0 && shown === undefined) continue;
    const said = met ? "met" : "not met";
    const nothing = shown === false ? ", and nothing shows it either way" : "";
    const listed = places
      .slice(0, MAX_PLACES)
      .map(({ file, line }) => `${file}:${line}`)
      .join(", ");
    const more =
      places.length > MAX_PLACES
        ? ` and ${places.length - MAX_PLACES} more`
        : "";
    const at = listed === "" ? "" : `: ${listed}${more}`;
    lines.set(id, `      review: ${said}${nothing}${at}\n`);
  }
  return lines;
}

/**
 * The acceptance criteria in force, one per line under their id with what the last review said of
 * it (`reviewLines`), and the answer that changed them.
 */
export function criteriaLines(
  t: TaskDetail,
  reviewed: ReadonlyMap<string, string>,
): string {
  const criteria = t.criteria ?? [];
  if (criteria.length === 0) return proposalLines(t);
  const each = criteria.map(
    (c) =>
      `    ${c.id}: ${c.text.split("\n").join("\n      ")}\n${reviewed.get(c.id) ?? ""}`,
  );
  const changed =
    t.criteriaChange === undefined
      ? ""
      : ` (${criteriaChangeText(t.criteriaChange)})`;
  return `  acceptance criteria${changed}:\n${each.join("")}${criteriaChanges(t)}`;
}

/** The criteria a worker proposed that wait at their gate, or that it could not propose. */
function proposalLines(t: TaskDetail): string {
  const offer = t.criteriaProposal;
  if (offer?.waiting !== true) return "";
  const each = offer.criteria.map((c) => `    ${c.id}: ${firstLine(c.text)}\n`);
  const none =
    offer.problem === undefined
      ? ""
      : `    none: ${firstLine(offer.problem)}\n`;
  return `  proposed criteria (by ${offer.by}, not in force until gate ${offer.gate} is answered):\n${each.join("")}${none}${criteriaChanges(t)}`;
}

/** What proposals and answers at gates did to single criteria, oldest first: one line per change. */
function criteriaChanges(t: TaskDetail): string {
  const lines = (t.criteriaHistory ?? []).flatMap((c) =>
    c.steps
      .filter((step) => step.by !== undefined)
      .map((step) => {
        const at = step.at === undefined ? "" : ` at ${step.at}`;
        const was = step.what === "removed" ? `: ${firstLine(c.text)}` : "";
        const gate = step.gate === undefined ? "" : ` at gate ${step.gate}`;
        return {
          at: step.at ?? "",
          line: `    ${c.id} ${step.what}${gate} by ${step.by}${at}${was}\n`,
        };
      }),
  );
  if (lines.length === 0) return "";
  // Steps are oldest first within a criterion; the list is by time across them, stably.
  lines.sort((a, b) => a.at.localeCompare(b.at));
  return `  criteria changes:\n${lines.map((l) => l.line).join("")}`;
}

/** The first line of a text, for a line that names it. */
function firstLine(text: string): string {
  return text.split("\n")[0] ?? "";
}
