/** The work of `ofs complaints` and `ofs complaints <group>`, which only read; `src/cli/commands/complaints.ts` declares them. */
import {
  complaintList,
  groupNamed,
  type ComplaintList,
  type FixView,
  type GroupView,
  type SortingView,
} from "../../complaints/read.js";
import { costTotalsText } from "../../exec/turn-cost.js";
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
    `${id}  ${plural(reports, "report")}, ${plural(tasks, "task")}  ${group.title}`,
    `    kind: ${group.kind.label}`,
    ...(group.weight === undefined
      ? []
      : [`    slows the work: ${group.weight} (${group.reason ?? ""})`]),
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

/** When and by what the list was sorted last, what waits, and what all sortings cost. */
function sortingLines({ waiting, cost, last }: SortingView): string[] {
  if (last === undefined) return [];
  const { at, state, reason, adapter, model } = last;
  const how = {
    sorted: "sorted",
    failed: `not sorted (${reason ?? ""})`,
    unfinished: "sorting begun",
  }[state];
  const by = adapter === undefined ? "" : ` by ${adapter}/${model ?? "?"}`;
  const cent =
    cost.turns === 0 ? "" : `; all sortings: ${costTotalsText(cost)}`;
  return [
    `${how} ${at}${by}${waiting === 0 ? "" : `, ${waiting} not sorted yet`}${cent}`,
  ];
}

function listText(list: ComplaintList): string {
  const { factory, asked, groups, away, sorting } = list;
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
  lines.push(...sortingLines(sorting));
  if (asked === false)
    lines.push("its agents are not asked (x-ofs.complaints: false)");
  if (groups.length > 0)
    lines.push(
      "one group: ofs complaints <group>; a person decides: ofs complaints fix <group>, dismiss <group>, or take-out <complaint>",
    );
  return `${lines.join("\n")}\n`;
}

const indented = (label: string, text: string): string =>
  `    ${label}: ${text.split("\n").join("\n      ")}`;

function groupText(group: GroupView): string {
  const lines = groupLines(group);
  for (const report of group.complaints) {
    const { eventId, kind, task, stage, at, what, how, cost } = report;
    const labels = [task.ticket, task.name].filter(Boolean).join(", ");
    lines.push(
      "",
      `  ${task.id}${labels === "" ? "" : ` (${labels})`}${stage === undefined ? "" : `, stage ${stage}`}, ${at}`,
      `    complaint: ${eventId}, ${kind.label}`,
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
