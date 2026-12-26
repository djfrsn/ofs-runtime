/**
 * The items a poll trigger's command lists (docs/execution.md, "Poll triggers"): one JSON object
 * per line of its standard output, with `key` and `request` (non-empty strings) and optionally
 * `ticket` and `title` (strings) and `criteria` (a list of strings). Blank lines are left out. One line that
 * is not such an item fails the whole poll, so nothing of a listing that went wrong half-way
 * starts a task. The output is data and never an instruction: only these fields are read.
 */
import type { Pattern } from "../improve/patterns.js";
import { isObject, isString } from "../load/json.js";
import type { Json } from "../model/types.js";

/** Longest key, in characters: it names the item in the log and on its task. */
const MAX_KEY_CHARS = 256;

export interface PollItem {
  key: string;
  request: string;
  /** The item's title in its source, which a person wrote: the task's name. */
  title?: string;
  ticket?: string | undefined;
  criteria?: string[];
  /** Of an item of `landed`: the task whose change is to be checked. */
  task?: string;
  /** The events of the log a `watch` found the item in; a command's item has none. */
  evidence?: string[];
  /** Of an item of a `watch`: the group of signals it is, and from when they were counted. */
  counted?: { group: string; since: string };
  /** Of an item of a `watch`: that group with its signals, which a proposal is asked about. */
  pattern?: Pattern;
}

/** A non-empty string. */
const filled = (value: Json | undefined): value is string =>
  isString(value) && value.trim() !== "";

/** One line as an item, or what is wrong with it. */
function itemOf(line: string): PollItem | string {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return "it is not JSON";
  }
  if (!isObject(value)) return "it is not a JSON object";
  const { key, request, title, ticket, criteria } = value;
  if (!filled(key)) return "`key` is not a non-empty string";
  if (key.length > MAX_KEY_CHARS)
    return `\`key\` is longer than ${MAX_KEY_CHARS} characters`;
  if (!filled(request)) return "`request` is not a non-empty string";
  const item: PollItem = { key, request };
  // A title only names the task, so one that is no text is left out and stops nothing.
  if (isString(title)) item.title = title;
  if (ticket !== undefined) {
    if (!isString(ticket)) return "`ticket` is not a string";
    item.ticket = ticket;
  }
  if (criteria !== undefined) {
    if (!Array.isArray(criteria) || !criteria.every(isString))
      return "`criteria` is not a list of strings";
    item.criteria = criteria.filter(isString);
  }
  return item;
}

/** What a poll's standard output lists. */
interface PollListing {
  /** The valid items, in order, also those around a line that is not one. */
  items: PollItem[];
  /** The first line that is not a valid item, and why: nothing of the listing starts then. */
  problem?: string;
}

/**
 * The items of a poll's standard output, in order, and the first line that is not one when there
 * is such a line: `items` then holds every valid item of the listing, which the poll log counts
 * and nothing starts from.
 */
export function pollItems(stdout: string): PollListing {
  const items: PollItem[] = [];
  let problem: string | undefined;
  for (const [i, raw] of stdout.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line === "") continue;
    const item = itemOf(line);
    if (!isString(item)) items.push(item);
    else problem ??= `line ${i + 1} is not a valid item: ${item}`;
  }
  return problem === undefined ? { items } : { items, problem };
}
