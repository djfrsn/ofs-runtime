import type { TaskResolution } from "../exec/resolution.js";

/** `resolved: commit <id> in <repo>; <note> (by <who> at <time>)`, the commit part when there is one. */
export function resolutionLine(resolution: TaskResolution): string {
  const where =
    resolution.commit === undefined
      ? ""
      : `commit ${resolution.commit}${resolution.repo === undefined ? "" : ` in ${resolution.repo}`}; `;
  return `resolved: ${where}${resolution.note} (by ${resolution.by} at ${resolution.at})`;
}
