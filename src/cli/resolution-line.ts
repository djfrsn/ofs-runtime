import { actorSuffix } from "../exec/actor.js";
import { doneByText } from "../exec/answerer.js";
import type { TaskResolution } from "../exec/resolution.js";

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
