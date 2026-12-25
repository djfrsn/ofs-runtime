/** The work of `ofs meets`; `src/cli/commands/meets.ts` declares the command. */
import { chooseFactory } from "../../runtime/choose-factory.js";
import { taskMeets } from "../../runtime/meets.js";
import type {
  MeetsLanding,
  MeetsPlace,
  MeetsReport,
  MeetsTask,
} from "../../runtime/meets-types.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

export interface MeetsFlags {
  factory?: string;
  json?: boolean;
}

/** File names on one line; one with a control character, which could hide the rest, is quoted. */
const listed = (files: readonly string[]) =>
  files.length === 0
    ? "git names no file"
    : files
        .map((file) => (/\p{Cc}/u.test(file) ? JSON.stringify(file) : file))
        .join(", ");

const short = (commit: string) => commit.slice(0, 12);

/** The task's ticket key and its name, those it has; empty for a task with neither. */
const label = ({ name, ticket }: MeetsTask) =>
  [ticket, name].filter(Boolean).join(" ");

/** What is said of a task in one repository, a line each. */
function placeLines(
  place: MeetsPlace,
  { asked, tasks }: MeetsReport,
): string[] {
  const { target, state } = place;
  if (state === "unavailable")
    return [`not compared: ${place.reason ?? "no reason is known"}`];
  if (state === "nothing") return ["has changed nothing yet"];
  const named = (id: string) => {
    const other = tasks.find((task) => task.id === id);
    const called = other && label(other);
    return called ? `${id} (${called})` : id;
  };
  const at =
    target === undefined ? "" : `${target.branch} (${short(target.commit)})`;
  const counted = place.uncommitted ? "; uncommitted work counted" : "";
  const lines = [
    state === "merges"
      ? `merges with ${at}${counted}`
      : `conflicts with ${at} already: ${listed(place.conflicts)}${counted}`,
  ];
  for (const { task, files } of place.meets)
    lines.push(
      `conflicts with ${named(task)} once one of them has landed: ${listed(files)}`,
    );
  for (const task of place.notCompared)
    lines.push(
      `not compared with ${named(task)}: neither merges with ${target?.branch ?? "its target"} now`,
    );
  if (place.onceLanded.length > 0)
    lines.push(
      `conflicts once ${asked ?? "it"} has landed: ${listed(place.onceLanded)}`,
    );
  return lines;
}

function taskText(task: MeetsTask, report: MeetsReport): string {
  const several = task.repositories.length > 1;
  const lines = task.repositories.flatMap((place) =>
    placeLines(place, report).map(
      (line) => `  ${several ? `${place.repository}: ` : ""}${line}\n`,
    ),
  );
  return `${[task.id, label(task), task.status].filter(Boolean).join("  ")}\n${lines.join("")}`;
}

function landingText(asked: string, landing: MeetsLanding): string {
  const { repository, target, commit, conflicts, reason } = landing;
  if (commit === undefined)
    return `${asked} names no commit of ${repository}, so nothing lands there\n`;
  const what = `${asked} (${short(commit)}) in ${repository}`;
  const at = `${target.branch} (${short(target.commit)})`;
  if (reason !== undefined)
    return `${what} was not compared with the tasks: ${reason}\n`;
  return conflicts.length === 0
    ? `${what} merges with ${at}\n`
    : `${what} conflicts with ${at} itself, so it was not compared with the tasks: ${listed(conflicts)}\n`;
}

function reportText(report: MeetsReport): string {
  const { asked, landing = [], tasks, factory } = report;
  if (tasks.length === 0)
    return `no open task of ${factory.name} has a git workspace\n`;
  return [
    ...landing.map((one) => landingText(asked ?? "", one)),
    ...tasks.map((task) => taskText(task, report)),
  ].join("");
}

export function meetsAction(
  context: CliContext,
  commit: string | undefined,
  opts: MeetsFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const factory = await chooseFactory(runtime, opts.factory);
    const report = await taskMeets(runtime, factory, commit);
    if (opts.json) json(context.io, report);
    else context.io.stdout(reportText(report));
    return EXIT.ok;
  });
}
