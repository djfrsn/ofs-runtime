/**
 * A task's friendly name (`ofs run --name`, the `name` field of `start_task`): a label for
 * people, kept on `task.created` and changed by `task.renamed` (`ofs rename`). It is in no branch
 * and finds no task; a ticket key does that. A task nobody named gets one from its request.
 */
import { derivedName } from "./derived-name.js";
import { NOT_ONE_LINE } from "./gate-note-types.js";

/** The longest name, in characters. */
const TASK_NAME_MAX = 100;
/** The longest title taken from a work source: a person wrote it there, so it is not cut. */
const SOURCE_TITLE_MAX = 256;

/** Why `name` cannot be a task's name, or undefined when it can. */
export function taskNameProblem(name: string): string | undefined {
  if (NOT_ONE_LINE.test(name))
    return "a name is one line of plain text, and this one holds a line break or a control character";
  const { length } = [...name.trim()];
  if (length === 0) return "a name may not be empty";
  if (length > TASK_NAME_MAX)
    return `a name is at most ${TASK_NAME_MAX} characters, and this one has ${length}`;
  return undefined;
}

/**
 * Why a task cannot be renamed to `name`, or undefined when it can: the rule of a name at the
 * start, but that a blank one is taken, since it takes the name away.
 */
export const renameProblem = (name: string): string | undefined =>
  name.trim() === "" ? undefined : taskNameProblem(name);

/** The name a task starts with, and where it came from; neither for a task without one. */
export interface StartName {
  name?: string;
  nameFrom?: "given" | "derived";
}

/** What a poll's item says of itself: its title in its source, and its own part of the request. */
export interface NamedItem {
  title?: string;
  request: string;
}

/** A title of a work source that can be a name as it is; undefined for any other. */
function usableTitle(title: string | undefined): string | undefined {
  const text = title?.trim() ?? "";
  const usable =
    text !== "" &&
    !NOT_ONE_LINE.test(text) &&
    [...text].length <= SOURCE_TITLE_MAX;
  return usable ? text : undefined;
}

/**
 * The name of a new task: the one it was given, else the title its item has in the work source,
 * else one derived from the request (for an item, from its own part: the text of the automation
 * is the same for every task it starts).
 */
export function startName(task: {
  name?: string | undefined;
  request: string;
  item?: NamedItem | undefined;
}): StartName {
  const given = task.name?.trim() ?? usableTitle(task.item?.title);
  if (given !== undefined) return { name: given, nameFrom: "given" };
  const derived = derivedName(task.item?.request ?? task.request);
  return derived === undefined ? {} : { name: derived, nameFrom: "derived" };
}
