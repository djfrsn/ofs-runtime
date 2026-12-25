/** The work of `ofs complaints` and `ofs complaints <group>`, which only read; `src/cli/commands/complaints.ts` declares them. */
import {
  complaintList,
  groupNamed,
  type ComplaintList,
  type FixView,
  type GroupView,
} from "../../complaints/read.js";
import { groupTitle } from "../../complaints/request.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withReadHome } from "../read-home.js";
import { json } from "../shared.js";

export interface ComplaintsFlags {
  factory?: string;
  json?: boolean;
}

const plural = (n: number, word: string): string =>
  `${n} ${word}${n === 1 ? "" : "s"}`;

/** How the fix of a group stands, in words. */
export function fixText({ state, status, taskId }: FixView): string {
  switch (state) {
    case "running":
      return `a fix is running: ${taskId} (${status})`;
    case "landed":
      return `a fix landed: ${taskId}`;
    case "completed":
      return `a fix is completed: ${taskId} (its log does not say that it landed)`;
    default:
      return `the last fix ${state === "failed" ? "failed" : "was cancelled"}: ${taskId}`;
  }
}

/** What is known of a group besides its complaints, one fact a line. */
function groupLines(group: GroupView): string[] {
  const { id, reports, tasks, costs, firstAt, lastAt, dismissed, fix } = group;
  const lines = [
    `${id}  ${plural(reports, "report")}, ${plural(tasks, "task")}  ${groupTitle(group)}`,
    `    cost: ${costs.map((cost) => cost.replace(/\s+/g, " ")).join("; ")}`,
    `    first ${firstAt}, last ${lastAt}`,
  ];
  if (dismissed !== undefined)
    lines.push(
      `    ${group.away ? "dismissed" : "dismissed before"}: ${dismissed.at} by ${dismissed.by}${dismissed.reason === undefined ? "" : `: ${dismissed.reason}`}`,
    );
  if (fix !== undefined) lines.push(`    ${fixText(fix)}`);
  return lines;
}

function listText({ factory, asked, groups, away }: ComplaintList): string {
  const lines = [
    groups.length === 0
      ? `no complaints in ${factory.name}`
      : `complaints of ${factory.name}: ${plural(groups.length, "group")}`,
  ];
  for (const group of groups)
    lines.push(...groupLines(group).map((line) => `  ${line}`));
  if (away > 0)
    lines.push(
      `${plural(away, "group")} dismissed, not shown until a new complaint comes in`,
    );
  if (asked === false)
    lines.push("its agents are not asked (x-ofs.complaints: false)");
  if (groups.length > 0)
    lines.push(
      "one group: ofs complaints <group>; a person decides: ofs complaints fix <group>, or dismiss <group>",
    );
  return `${lines.join("\n")}\n`;
}

const indented = (label: string, text: string): string =>
  `    ${label}: ${text.split("\n").join("\n      ")}`;

function groupText(group: GroupView): string {
  const lines = groupLines(group);
  for (const { task, stage, at, what, how, cost } of group.complaints) {
    const labels = [task.ticket, task.name].filter(Boolean).join(", ");
    lines.push(
      "",
      `  ${task.id}${labels === "" ? "" : ` (${labels})`}${stage === undefined ? "" : `, stage ${stage}`}, ${at}`,
      indented("what", what),
      indented("see it again", how),
      indented("cost", cost),
    );
  }
  return `${lines.join("\n")}\n`;
}

/** The list of the factory, or one group of it, also one that is dismissed. */
export function complaintsAction(
  context: CliContext,
  named: string | undefined,
  flags: ComplaintsFlags,
): Promise<void> {
  const { io } = context;
  return withReadHome(context, flags.factory, async (entry, home, env) => {
    if (named !== undefined) {
      const group = groupNamed(home.storeOrNone(entry), named, entry.name);
      if (flags.json) json(io, group);
      else io.stdout(groupText(group));
      return EXIT.ok;
    }
    const list = await complaintList(home, entry, env);
    if (flags.json) json(io, list);
    else io.stdout(listText(list));
    return EXIT.ok;
  });
}
