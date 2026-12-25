/**
 * A task's friendly name (`ofs run --name`, the `name` field of `start_task`): a label for
 * people, kept on `task.created` and changed by `task.renamed` (`ofs rename`). It is in no branch
 * and finds no task; a ticket key does that.
 */
import { NOT_ONE_LINE } from "./gate-note-types.js";

/** The longest name, in characters. */
const TASK_NAME_MAX = 100;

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
