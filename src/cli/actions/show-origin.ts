/** Where a task came from, as `ofs show` prints it: who created it, what started it, what caused it. */
import { actorText } from "../../exec/actor.js";
import { queueStartText } from "../../exec/queue-log.js";
import type { TaskDetail } from "../../runtime/read.js";
import { triggerLine } from "./started-by.js";

/** Who created the task (docs/events.md); nothing for a log that does not say. */
function createdByLine(t: TaskDetail): string {
  return t.createdBy === undefined
    ? ""
    : `  created by: ${actorText(t.createdBy)}\n`;
}

/** The landed task that caused what this one is to mend; nothing for a task without a cause. */
function causeLine({ causedBy }: TaskDetail): string {
  if (causedBy === undefined) return "";
  const { task, commit } = causedBy;
  const at = commit === undefined ? "" : ` (commit ${commit.slice(0, 12)})`;
  return `  caused by: task ${task}${at}\n`;
}

/** The lane of the queue it came from, and why it was that lane's turn. */
const queueLine = ({ queueStart }: TaskDetail): string =>
  queueStart === undefined
    ? ""
    : `  started by the queue: ${queueStart.key}, from ${queueStartText(queueStart)}\n`;

/** The lines of a task's origin; none for a task whose log says nothing of it. */
export const originLines = (t: TaskDetail): string =>
  createdByLine(t) + queueLine(t) + triggerLine(t) + causeLine(t);
