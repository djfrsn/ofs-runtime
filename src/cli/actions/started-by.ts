/** What `ofs show` and `ofs log` say of the automation that started a task. */
import type { TaskTrigger } from "../../exec/event-payloads.js";
import { TERMINAL_STATUSES } from "../../exec/store.js";
import type { TaskDetail } from "../../runtime/read.js";

/** The loop the automation said it was when it started the task; nothing for one that is none. */
export const loopText = ({ loop }: Pick<TaskTrigger, "loop">): string =>
  loop === undefined ? "" : ` (${loop} loop)`;

/** The automation that started the task, and the item, the due time or the request it was for. */
export function triggerLine(t: TaskDetail): string {
  if (t.trigger === undefined) return "";
  return `  started by: automation ${t.trigger.automation}${loopText(t.trigger)}, ${startedFor(t.trigger)}\n${urgentLine(t)}`;
}

/** What the automation started the task for: its schedule, somebody's request, or an item. */
function startedFor({ key, by, claimant, after }: TaskTrigger): string {
  if (by === "schedule") return `its schedule due ${key}`;
  if (by === "asked") return `asked for ${key}`;
  const claimed = claimant === undefined ? "" : `, claimed as ${claimant}`;
  const expired =
    after?.expired === undefined
      ? ""
      : `, whose claim ran out ${after.expired}`;
  const taken =
    after === undefined ? "" : `, taken over from ${after.by}${expired}`;
  return `item ${JSON.stringify(key)}${claimed}${taken}`;
}

/** That the task goes first, and which automation said so; nothing once it has finished. */
function urgentLine(t: TaskDetail): string {
  return t.trigger?.urgent !== true || TERMINAL_STATUSES.includes(t.status)
    ? ""
    : `  goes first: for a run slot and in the work pool (x-ofs.poll.urgent of automation ${t.trigger.automation})\n`;
}
