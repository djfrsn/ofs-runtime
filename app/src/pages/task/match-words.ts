/** What a near match is said to be on the page of its task: how much is alike, and what is not. */
import { branchOf, type MatchData, percentOf } from "../../data/near-match.ts";
import type { MatchFile, MatchSide } from "../../kit/match-lines.tsx";
import { plural } from "./event-parts.ts";
import type { NearMatchData, TaskData } from "./reads.ts";

/** "41 of 42 changed lines · 98%". */
export const linesSaid = (match: MatchData) =>
  `${match.matching.toLocaleString("en-US")} of ${plural(match.total, "changed line")} · ${percentOf(match)}%`;

/** How much of the work is there, in words. The runner offers nothing under three fifths. */
export function shareSaid(match: MatchData): string {
  const percent = percentOf(match);
  const much =
    percent === 100
      ? "All"
      : percent >= 90
        ? "Nearly all"
        : percent >= 80
          ? "Most"
          : percent >= 70
            ? "About three quarters"
            : percent >= 62
              ? "About two thirds"
              : "More than half";
  return `${much} of this task's work is on ${branchOf(match)}`;
}

/** What the lines of a file that are not shown are. */
function leftOut(count: number, shown: number, only: boolean) {
  if (count > shown)
    return shown === 0
      ? `${plural(count, "line")}, not kept with the match.`
      : `${plural(count - shown, "more line")}, not kept with the match.`;
  return only && count === 0
    ? "The whole file; it has no lines to show."
    : undefined;
}

type File = NearMatchData["files"][number];

/** The runner writes each line with its sign before it. */
const lineOf = (line: string, at: number) => ({
  at,
  kind: line.startsWith("-") ? ("removed" as const) : ("added" as const),
  text: line.slice(1),
});

function filesOf(files: readonly File[], side: "task" | "target"): MatchFile[] {
  return files.flatMap((file) => {
    const [count, lines] =
      side === "task"
        ? [file.taskLines, file.onlyTask]
        : [file.targetLines, file.onlyTarget];
    const only = file.only === side;
    if (count === 0 && !only) return [];
    const { path, repo } = file;
    return [
      {
        path,
        name: repo === undefined ? path : `${repo}: ${path}`,
        lines: lines.map((line, at) => lineOf(line, at)),
        note: leftOut(count, lines.length, only),
      },
    ];
  });
}

/** The two lists: what only the task has, and what only the commit has. */
export function sidesOf(match: NearMatchData): readonly MatchSide[] {
  const { files, filesTotal } = match;
  const branch = branchOf(match);
  const more = filesTotal - files.length;
  const note =
    more <= 0
      ? undefined
      : `${plural(more, "more file")} ${more === 1 ? "differs" : "differ"}, not kept with the match.`;
  const sum = files.reduce((lines, file) => lines + file.targetLines, 0);
  return [
    {
      title: `In this task, not on ${branch}`,
      about: `Work ${branch} would lose if you say yes`,
      count: match.total - match.matching,
      files: filesOf(files, "task"),
      note,
      none: "Nothing: every line of this task is there.",
    },
    {
      title: `On ${branch}, not in this task`,
      about: "Changes someone made beyond the task",
      count: sum,
      // Of the files that are not listed nothing says how many lines they have.
      least: more > 0,
      files: filesOf(files, "target"),
      note,
      none: "Nothing: the commit has no other change.",
    },
  ];
}

/** "This failed task looks finished". */
export const asksTitle = ({ status }: TaskData) =>
  `This ${status === "cancelled" ? "cancelled" : "failed"} task looks finished`;

/** Whether the commit was made after the task stopped; an older one was found on the branch too. */
export const madeAfter = (task: TaskData, { committedAt }: NearMatchData) =>
  task.finishedAt !== undefined &&
  Date.parse(committedAt) > Date.parse(task.finishedAt);
