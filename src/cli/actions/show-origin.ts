/** Where a task came from, as `ofs show` prints it: who created it, what started it, what caused it. */
import { actorText } from "../../exec/actor.js";
import { TERMINAL_STATUSES } from "../../exec/store.js";
import type { TaskDetail } from "../../runtime/read.js";

/** The automation that started the task, and the item, the due time or the request it was for. */
function triggerLine(t: TaskDetail): string {
  if (t.trigger === undefined) return "";
  const { automation, key, by, claimant, after } = t.trigger;
  if (by === "schedule")
    return `  started by: automation ${automation}, its schedule due ${key}\n`;
  if (by === "asked")
    return `  started by: automation ${automation}, asked for ${key}\n`;
  const claimed = claimant === undefined ? "" : `, claimed as ${claimant}`;
  const expired =
    after?.expired === undefined
      ? ""
      : `, whose claim ran out ${after.expired}`;
  const taken =
    after === undefined ? "" : `, taken over from ${after.by}${expired}`;
  return `  started by: automation ${automation}, item ${JSON.stringify(key)}${claimed}${taken}\n${urgentLine(t)}`;
}

/** That the task goes first, and which automation said so; nothing once it has finished. */
function urgentLine(t: TaskDetail): string {
  return t.trigger?.urgent !== true || TERMINAL_STATUSES.includes(t.status)
    ? ""
    : `  goes first: for a run slot and in the work pool (x-ofs.poll.urgent of automation ${t.trigger.automation})\n`;
}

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

/** The lines of a task's origin; none for a task whose log says nothing of it. */
export const originLines = (t: TaskDetail): string =>
  createdByLine(t) + triggerLine(t) + causeLine(t);
