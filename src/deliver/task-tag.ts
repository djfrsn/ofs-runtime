/**
 * The tag of the line that names a task, `<tag>: <task id>`: the last line of the description of a
 * pull request the runtime opens, and what the runner looks for in the commits of a target branch
 * (docs/delivery.md, docs/cli.md "Resolved by the runtime"; D-task-tag-1). A factory names its own
 * with `x-ofs.taskTag`.
 */
import { z } from "zod";
import type { Json } from "../model/types.js";

/** The tag of a factory that names none. */
export const DEFAULT_TASK_TAG = "ofs-task";

/** What a tag is refused with, in one sentence for a person. */
export const TASK_TAG_RULE =
  "a tag holds letters, digits and hyphens only, and at least one of them";

const TaskTag = z.string().regex(/^[A-Za-z0-9-]+$/);

export const isTaskTag = (value: Json): boolean =>
  TaskTag.safeParse(value).success;

/**
 * The value of `x-ofs.taskTag`; undefined when the factory names no tag. Throws when it is there
 * and is no tag; `ofs validate` reports the same thing as `x-ofs/invalid-task-tag`.
 */
export function taskTagSetting(value: Json | undefined): string | undefined {
  if (value === undefined) return undefined;
  const parsed = TaskTag.safeParse(value);
  if (!parsed.success)
    throw new Error(`factory: x-ofs.taskTag is no tag: ${TASK_TAG_RULE}`);
  return parsed.data;
}
