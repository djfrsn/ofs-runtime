import { actorSuffix } from "../exec/actor.js";
import { doneByText } from "../exec/answerer.js";
import {
  nearMatchText,
  type NearMatch,
  type TaskResolution,
} from "../exec/resolution.js";

/**
 * `resolved: commit <id> in <repo>; <note> (by <who> at <time>)`, the commit part when there is
 * one, and the actor at the end when the log names one.
 */
export function resolutionLine(resolution: TaskResolution): string {
  const where =
    resolution.commit === undefined
      ? ""
      : `commit ${resolution.commit}${resolution.repo === undefined ? "" : ` in ${resolution.repo}`}; `;
  return `resolved: ${where}${resolution.note} (by ${doneByText(resolution)} at ${resolution.at})${actorSuffix(resolution)}`;
}

/** The lines only one side has, each on its own line; says when the record holds only some. */
function side(name: string, lines: readonly string[], all: number): string {
  if (all === 0) return "";
  const some =
    lines.length === all ? "" : ` (${lines.length} of ${all} recorded)`;
  const text = lines.map((line) => `        ${line}\n`).join("");
  return `      only ${name}${some}:\n${text}`;
}

/** Says of a file only one side changed which one that is. */
function onlyIn(changed: "task" | "target" | undefined): string {
  if (changed === undefined) return "";
  return changed === "task"
    ? " (changed only in the task's work)"
    : " (changed only on the target)";
}

/** The near match that waits on a task, as `ofs show` prints it, with the two answers. */
export function nearMatchLines(task: {
  id: string;
  nearMatch?: NearMatch;
}): string {
  const match = task.nearMatch;
  if (match === undefined) return "";
  const files = match.files.map((file) => {
    const repo = file.repo === undefined ? "" : `${file.repo}: `;
    const own = side("in the task's work", file.onlyTask, file.taskLines);
    const theirs = side("on the target", file.onlyTarget, file.targetLines);
    return `    ${repo}${file.path}${onlyIn(file.only)}\n${own}${theirs}`;
  });
  const more = match.filesTotal - match.files.length;
  if (more > 0) files.push(`    and ${more} more files that differ\n`);
  const commit = match.commit.slice(0, 12);
  return [
    `  near match: ${nearMatchText(match)}, committed ${match.committedAt}\n`,
    ...files,
    `    it is the task's work: ofs resolve ${task.id} --confirm ${commit}\n`,
    `    it is not: ofs resolve ${task.id} --refuse ${commit}\n`,
  ].join("");
}
