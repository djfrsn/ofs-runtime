/**
 * The acceptance criteria given with a task's request (`ofs run --criteria <file>`, the `criteria`
 * field of the MCP tool `start_task`): a numbered list of statements the change must make true,
 * usually written as given/when/then. They are recorded on `task.created` as `{ id, text }` with
 * the ids `AC1`, `AC2`, ... and reach every stage: an implementing stage builds and tests against
 * them, and a review validates each one (docs/review.md). An answer that sends the task back to
 * work can replace them (`ofs answer --criteria`): its `gate.answered` carries the new ones, and
 * every reader takes the ones in force from the log (`criteriaInForce` in `answerer.ts`).
 *
 * A factory can require them (`x-ofs.request.criteria: required`); a task without them is then
 * refused before it exists (`criteriaRefusal`).
 */
import { isObject } from "../load/json.js";
import type { EffectiveFactory } from "../model/types.js";
import {
  CRITERIA_EVENTS,
  criteriaChangeText,
  criteriaHistory,
  criteriaInForce,
  criteriaOnTable,
  type CriteriaInForce,
} from "./answerer.js";
import type { CriterionOp, TaskCriterion } from "./events.js";
import type { Store } from "./store.js";

/** Most criteria one task carries. */
const MAX_CRITERIA = 50;
/** Longest text of one criterion, in characters. */
const MAX_CRITERION_CHARS = 4000;

/** The criteria of a request, or the one problem that refuses them. */
export type ParsedCriteria =
  | { criteria: TaskCriterion[]; problem?: undefined }
  | { problem: string; criteria?: undefined };

/** A numbered item: `1.` or `1)` and the text after it. */
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
/** An item with a mark: `-`, `*` or `+`, a checkbox or none, and the text after them. */
const MARKED = /^(\s*)[-*+]\s+(?:\[[ xX]\]\s+)?(.*)$/;
/** A heading line (`# Acceptance criteria`): left out wherever it stands. */
const HEADING = /^\s*#/;

/**
 * The texts of a criteria file. Three forms, and a file is read as one of them:
 *
 * - **a list with marks**, when its first line starts with `-`, `*` or `+`: each such line starts
 *   a criterion, and one further in than the first is a part of the criterion it stands under;
 * - **a numbered list**, when any line starts with `1.` or `1)` (any number): each such line
 *   starts a criterion, and the lines up to the next numbered line belong to it;
 * - **paragraphs** otherwise: each block of lines between blank lines is one criterion.
 *
 * A line that starts with `#` is a heading and is left out. The numbers written in the file are
 * not kept: the ids are `AC1`, `AC2`, ... in the order of the file. Text before the first
 * numbered item of a numbered list is refused, because it would belong to no criterion.
 */
function criteriaTexts(text: string): string[] | { problem: string } {
  const lines = linesOf(text);
  return (
    itemTexts(lines) ??
    lines
      .join("\n")
      .split(/\n\s*\n/)
      .map((block) => block.trim())
  );
}

/** The lines of a text that count: no heading, and no white space at the end. */
function linesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .filter((line) => !HEADING.test(line))
    .map((line) => line.trimEnd());
}

/** The items of the two forms that are a list, with marks or numbered; undefined for paragraphs. */
function itemTexts(
  lines: readonly string[],
): string[] | { problem: string } | undefined {
  const mark = MARKED.exec(lines.find((line) => line.trim() !== "") ?? "");
  if (mark !== null) return markedTexts(lines, mark[1]?.length ?? 0);
  if (!lines.some((line) => NUMBERED.test(line))) return undefined;
  const items: string[][] = [];
  for (const line of lines) {
    const first = NUMBERED.exec(line)?.[1];
    const current = items.at(-1);
    if (first !== undefined) items.push([first]);
    else if (current !== undefined) current.push(line);
    else if (line.trim() !== "")
      return {
        problem: `the text ${JSON.stringify(line.trim())} stands before the first numbered item and belongs to no criterion`,
      };
  }
  return items.map((item) => item.join("\n").trim());
}

/** The items of a list with marks whose first item stands `indent` characters in. */
function markedTexts(lines: readonly string[], indent: number): string[] {
  const items: string[][] = [];
  for (const line of lines) {
    const [, before = "", text = ""] = MARKED.exec(line) ?? [];
    if (MARKED.test(line) && before.length <= indent) items.push([text]);
    else items.at(-1)?.push(line);
  }
  return items.map((item) => item.join("\n").trim());
}

/**
 * The criteria of a list of texts, one each, in order, with the ids `AC1`, `AC2`, .... Empty texts are dropped; none left, too many,
 * or one that is too long is the problem returned.
 */
export function criteriaOf(texts: readonly string[]): ParsedCriteria {
  const kept = texts.map((t) => t.trim()).filter((t) => t !== "");
  if (kept.length === 0) return { problem: "holds no criterion" };
  if (kept.length > MAX_CRITERIA)
    return {
      problem: `holds ${kept.length} criteria, and a task carries at most ${MAX_CRITERIA}`,
    };
  const long = kept.findIndex((t) => t.length > MAX_CRITERION_CHARS);
  if (long >= 0)
    return {
      problem: `criterion ${long + 1} has ${kept[long]?.length} characters, and a criterion has at most ${MAX_CRITERION_CHARS}`,
    };
  return { criteria: kept.map((text, i) => ({ id: `AC${i + 1}`, text })) };
}

/**
 * What one entry of a list of texts gives: its items when it is itself a list of two or more,
 * read as a criteria file is; else the entry as it was sent (one statement, paragraphs, or text
 * before a first numbered item).
 */
function entryTexts(entry: string): string[] {
  const items = itemTexts(linesOf(entry));
  if (!Array.isArray(items)) return [entry];
  const filled = items.filter((item) => item !== "");
  return filled.length > 1 ? filled : [entry];
}

/**
 * The criteria of the list of texts a new task is given (`start_task`, a poll's item, a proposing
 * stage): as `criteriaOf`, with an entry that holds a list taken apart, so that each criterion is
 * an item of its own. The limits hold for what comes out.
 */
export function criteriaOfEntries(entries: readonly string[]): ParsedCriteria {
  return criteriaOf(entries.flatMap(entryTexts));
}

/** The criteria a criteria file holds (the format is above), or the problem that refuses it. */
export function parseCriteria(text: string): ParsedCriteria {
  const texts = criteriaTexts(text);
  return Array.isArray(texts) ? criteriaOf(texts) : texts;
}

/** Whether the factory requires criteria with every request (`x-ofs.request.criteria`). */
function criteriaRequired(factory: Pick<EffectiveFactory, "ext">): boolean {
  const x = factory.ext["x-ofs"];
  const request = isObject(x) ? x["request"] : undefined;
  return isObject(request) && request["criteria"] === "required";
}

/** The factory's own limit of a task's criteria (`x-ofs.request.maxCriteria`); undefined unless set. */
function declaredLimit(ext: EffectiveFactory["ext"]): number | undefined {
  const x = ext["x-ofs"];
  const request = isObject(x) ? x["request"] : undefined;
  const max = isObject(request) ? request["maxCriteria"] : undefined;
  return Number.isInteger(max) ? Number(max) : undefined;
}

/** The most criteria a task of this factory may have: the factory's limit, else the runtime's. */
export function criteriaLimit(ext: EffectiveFactory["ext"]): number {
  return Math.min(declaredLimit(ext) ?? MAX_CRITERIA, MAX_CRITERIA);
}

/**
 * Why a task of this factory may not have `count` criteria in force: the factory sets a limit
 * below it (`x-ofs.request.maxCriteria`, off unless set). Undefined otherwise.
 */
export function overCriteriaLimit(
  ext: EffectiveFactory["ext"],
  count: number,
): string | undefined {
  const max = declaredLimit(ext);
  if (max === undefined || count <= max) return undefined;
  return `${count} acceptance criteria are more than a task of this factory may have (x-ofs.request.maxCriteria: ${Number(max)} in its factory.yaml): give at most ${Number(max)}, or split the work into more tasks`;
}

/**
 * Why a task may not be created: the factory requires acceptance criteria and the request has
 * none, or it has more than the factory allows. Undefined otherwise. The same words for every
 * way a task is started.
 */
export function criteriaRefusal(
  factory: Pick<EffectiveFactory, "ext" | "name">,
  criteria: readonly TaskCriterion[] | undefined,
): string | undefined {
  const over = overCriteriaLimit(factory.ext, criteria?.length ?? 0);
  if (over !== undefined) return `${factory.name}: ${over}`;
  if (!criteriaRequired(factory) || (criteria?.length ?? 0) > 0)
    return undefined;
  return `${factory.name} requires acceptance criteria with every request (x-ofs.request.criteria: required in its factory.yaml): give them with \`ofs run --criteria <file>\`, or with the \`criteria\` field of start_task`;
}

/**
 * The section of an implementing stage's prompt that lists the criteria, or "" when the task has
 * none: the implementer builds and tests against the same list the review validates.
 */
function criteriaPromptSection({ criteria, change }: CriteriaInForce): string {
  if (criteria.length === 0) return "";
  const origin =
    change === undefined
      ? "Given with the task's request."
      : `The criteria were ${criteriaChangeText(change)}; these replace every one given before.`;
  return [
    "## Acceptance criteria",
    `${origin} The change is done when every one of them holds; build and test against this list, and a review checks each of them by its id:`,
    "",
    ...criteria.map((c) => `- \`${c.id}\` ${c.text.split("\n").join("\n  ")}`),
  ].join("\n");
}

/** The criteria section of a task's implementing stages, read from its log ("" without criteria). */
export function storedCriteriaSection(store: Store, taskId: string): string {
  return criteriaPromptSection(
    criteriaInForce(store.eventsOf(taskId, CRITERIA_EVENTS)),
  );
}

/** A list of criteria as an answer records it: the list, and the changes that lead to it. */
export interface CriteriaAfter {
  /** The list in force before the answer. */
  before: TaskCriterion[];
  criteria: TaskCriterion[];
  ops: CriterionOp[];
}

/** One change to the list in force asked for at a gate (`ofs answer --add-criterion` and the like). */
export type CriterionEdit =
  | { op: "add"; text: string }
  | { op: "remove"; id: string }
  | { op: "change"; id: string; text: string };

/** The highest number an id of the form `AC<n>` has had in the task's log; 0 without any. */
function highestNumber(events: Parameters<typeof criteriaHistory>[0]): number {
  return Math.max(
    0,
    ...criteriaHistory(events).map((c) =>
      Number(/^AC(\d+)$/.exec(c.id)?.[1] ?? 0),
    ),
  );
}

/**
 * A list given whole at a gate (`ofs answer --criteria`), as the answer records it: the list with
 * the ids it has in this task, and the changes that lead to it from the list in force.
 *
 * The list in force is the one an answer changes: a proposal that waits at its gate, else the
 * criteria in force (`criteriaOnTable`). A given text that equals one in force keeps that criterion's id (equal texts pair up in
 * order, first with first). Any other is new and takes the number after the highest the task's
 * log has used, so no id is given twice. A criterion in force that no given text equals is
 * removed. The order is the given one. `events` are the task's `CRITERIA_EVENTS`.
 */
export function criteriaAfter(
  events: Parameters<typeof criteriaHistory>[0],
  given: readonly TaskCriterion[],
): CriteriaAfter {
  const before = criteriaOnTable(events);
  const left = [...before];
  let last = highestNumber(events);
  const added: CriterionOp[] = [];
  const criteria = given.map(({ text }) => {
    const at = left.findIndex((c) => c.text === text);
    const kept = at < 0 ? undefined : left.splice(at, 1)[0];
    if (kept !== undefined) return kept;
    last += 1;
    const fresh = { id: `AC${last}`, text };
    added.push({ op: "add", ...fresh });
    return fresh;
  });
  const removed = left.map((c): CriterionOp => ({ op: "remove", id: c.id }));
  return { before, criteria, ops: [...removed, ...added] };
}

/**
 * The list in force after single changes to it (`--remove-criterion`, `--change-criterion`,
 * `--add-criterion`), in the order given: a removed criterion goes, a changed one keeps its id
 * and place, an added one comes last with the number after the highest the task's log has used.
 * Or the problem that refuses them: an id that is not in force or is named twice, an empty text,
 * no criterion left, or a list over the limits of any list of criteria.
 */
export function criteriaEdited(
  events: Parameters<typeof criteriaHistory>[0],
  edits: readonly CriterionEdit[],
): CriteriaAfter | { problem: string } {
  const before = criteriaOnTable(events);
  const criteria = [...before];
  const ops: CriterionOp[] = [];
  const named = new Set<string>();
  let last = highestNumber(events);
  for (const edit of edits) {
    const text = edit.op === "remove" ? "-" : edit.text.trim();
    if (text === "") return { problem: "a criterion needs a text" };
    if (edit.op === "add") {
      last += 1;
      const fresh = { id: `AC${last}`, text };
      criteria.push(fresh);
      ops.push({ op: "add", ...fresh });
      continue;
    }
    const at = criteria.findIndex((c) => c.id === edit.id);
    if (named.has(edit.id))
      return { problem: `${edit.id} is named more than once` };
    if (at < 0)
      return {
        problem: `no criterion ${edit.id} is in force (${before.length === 0 ? "the task has none" : `they are ${before.map((c) => c.id).join(", ")}`})`,
      };
    named.add(edit.id);
    if (edit.op === "remove") {
      criteria.splice(at, 1);
      ops.push({ op: "remove", id: edit.id });
    } else {
      criteria[at] = { id: edit.id, text };
      ops.push({ op: "change", id: edit.id, text });
    }
  }
  if (criteria.length === 0)
    return { problem: "they would leave the task without a criterion" };
  const { problem } = criteriaOf(criteria.map((c) => c.text));
  return problem === undefined
    ? { before, criteria, ops }
    : { problem: `the list ${problem}` };
}

/** The first line of a criterion's text, under its id. */
function firstLine(c: TaskCriterion): string {
  return `${c.id}: ${c.text.split("\n")[0] ?? ""}`;
}

/**
 * What an answer does to the criteria, one line per criterion: those in force after it as
 * `kept`, `changed` or `added`, then the `removed` ones. Printed before the answer is recorded.
 */
export function criteriaChangeLines(after: CriteriaAfter): string[] {
  const how = new Map(after.ops.map((op) => [op.id, op.op]));
  const word = { add: "added", change: "changed", remove: "removed" };
  return [
    ...after.criteria.map((c) => {
      const op = how.get(c.id);
      return `${op === undefined ? "kept" : word[op]} ${firstLine(c)}`;
    }),
    ...after.before
      .filter((c) => how.get(c.id) === "remove")
      .map((c) => `removed ${firstLine(c)}`),
  ];
}

/** The criteria of a list a caller gave as a field (`start_task`); throws naming the field. */
export function listedCriteria(
  texts: readonly string[] | undefined,
): TaskCriterion[] | undefined {
  if (texts === undefined || texts.length === 0) return undefined;
  const parsed = criteriaOfEntries(texts);
  if (parsed.criteria === undefined)
    throw new Error(`criteria: the list ${parsed.problem}`);
  return parsed.criteria;
}
