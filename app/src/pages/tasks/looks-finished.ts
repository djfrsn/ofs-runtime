/** What the row of a task says while a commit that seems to hold its work waits for a yes or a no. */
import { branchOf, percentOf } from "../../data/near-match.ts";
import type { TaskData } from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

/** It keeps its status, and says how much of its work was found, with the commit of it. */
export function looksFinishedOf<Mark>(
  { stage, looksFinished: match }: Pick<TaskData, "stage" | "looksFinished">,
  mark: Mark,
  state: "Failed" | "Cancelled",
) {
  if (match === undefined) return undefined;
  const code = match.commit.slice(0, 7);
  const was = stage === undefined ? state : `${state} at ${stageName(stage)}`;
  return {
    mark,
    state: `${state}, looks finished`,
    pill: {
      state: "ok",
      word: "Looks finished",
      detail: `${was} · ${code} on ${branchOf(match)} has ${percentOf(match)}% of its lines`,
    },
    place: { text: code },
  } as const;
}
