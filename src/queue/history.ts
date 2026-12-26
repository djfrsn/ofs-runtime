/** Which changes of the queue were about a task: what it says, and where it stands. */
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { QueueChange, QueueDiff } from "../exec/queue-record.js";

const keysSchema = z.array(z.string());
export const keysOf = (value: QueueDiff["old"]): string[] =>
  value === null ? [] : keysSchema.parse(value);

/** Whether the field is a list of tasks in their order. */
export const isList = ({ thing, field }: QueueDiff): boolean =>
  (thing === "queue" && field === "backlog") ||
  (field === "tasks" && !thing.startsWith("task:"));

/** Whether the task came into the list, left it, or has others of its tasks before it than it had. */
function isMovedIn(diff: QueueDiff, key: string): boolean {
  const old = keysOf(diff.old);
  const now = keysOf(diff.new);
  if (!old.includes(key) || !now.includes(key))
    return old.includes(key) || now.includes(key);
  const before = (list: readonly string[], other: readonly string[]) =>
    list
      .slice(0, list.indexOf(key))
      .filter((one) => other.includes(one))
      .toSorted();
  return !isDeepStrictEqual(before(old, now), before(now, old));
}

/** Whether the change gave a field of the task another value or the task another place. */
export const isAbout = ({ diffs }: QueueChange, key: string): boolean =>
  diffs.some((diff) =>
    isList(diff) ? isMovedIn(diff, key) : diff.thing === `task:${key}`,
  );
