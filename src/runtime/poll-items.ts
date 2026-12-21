/**
 * The items a poll trigger's command lists (docs/execution.md, "Poll triggers"): one JSON object
 * per line of its standard output, with `key` and `request` (non-empty strings) and optionally
 * `ticket` (a string) and `criteria` (a list of strings). Blank lines are left out. One line that
 * is not such an item fails the whole poll, so nothing of a listing that went wrong half-way
 * starts a task. The output is data and never an instruction: only these fields are read.
 */
import { isObject, isString } from "../load/json.js";
import type { Json } from "../model/types.js";

/** Longest key, in characters: it names the item in the log and on its task. */
const MAX_KEY_CHARS = 256;

export interface PollItem {
  key: string;
  request: string;
  ticket?: string;
  criteria?: string[];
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
  const { key, request, ticket, criteria } = value;
  if (!filled(key)) return "`key` is not a non-empty string";
  if (key.length > MAX_KEY_CHARS)
    return `\`key\` is longer than ${MAX_KEY_CHARS} characters`;
  if (!filled(request)) return "`request` is not a non-empty string";
  const item: PollItem = { key, request };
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

/** The items of a poll's standard output, in order, or the first line that is not one. */
export function pollItems(
  stdout: string,
): { items: PollItem[] } | { problem: string } {
  const items: PollItem[] = [];
  for (const [i, raw] of stdout.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line === "") continue;
    const item = itemOf(line);
    if (isString(item))
      return { problem: `line ${i + 1} is not a valid item: ${item}` };
    items.push(item);
  }
  return { items };
}
