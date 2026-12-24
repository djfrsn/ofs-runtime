/**
 * What every page says alike of a near match (docs/cli.md, "A near match"): a commit that holds
 * most of the work of a task that failed or was cancelled, on which a person has not said yet
 * whether it is that work.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { type Ask, type OverviewAnswer, overviewAnswer } from "./reads.ts";

/** The commit, and how much of the task's work it holds. */
export const Match = z.object({
  repo: z.string(),
  /** A log from before the runner recorded the branch does not say it. */
  branch: z.string().optional(),
  commit: z.string(),
  matching: z.number(),
  total: z.number(),
  /** When the runner found it. */
  at: z.string(),
});

export type MatchData = z.infer<typeof Match>;

const LooksFinished = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  id: z.string(),
  ticket: z.string().optional(),
  name: z.string().optional(),
  title: z.string(),
  status: z.string(),
  match: Match,
});

export type LooksFinishedData = z.infer<typeof LooksFinished>;

/** The tasks that look finished, of every factory; none where a server does not say. */
export const LooksFinishedList = z.array(LooksFinished).catch([]);

type Shared = Pick<MatchData, "matching" | "total">;

const shareOf = ({ matching, total }: Shared) =>
  total > 0 ? matching / total : 0;

/** In whole percent: 100 is said only where nothing is missing. */
export const percentOf = (match: Shared) =>
  match.matching >= match.total
    ? 100
    : Math.min(99, Math.round(shareOf(match) * 100));

/** The branch the commit is on, in words where the log does not name it. */
export const branchOf = ({ branch }: Pick<MatchData, "branch">) =>
  branch ?? "the target branch";

/** The most alike first; of those that are alike as much, the one found first. */
export const mostAlike = (
  tasks: readonly LooksFinishedData[],
): readonly LooksFinishedData[] =>
  tasks.toSorted(
    (a, b) =>
      shareOf(b.match) - shareOf(a.match) ||
      a.match.at.localeCompare(b.match.at) ||
      a.id.localeCompare(b.id),
  );

const Answer = z.object({ looksFinished: LooksFinishedList });
const select = (answer: OverviewAnswer) =>
  mostAlike(Answer.parse(answer).looksFinished);

/** All of them, in the order they are gone through: a part of the overview the frame reads. */
export const looksFinishedQuery = (ask: Ask) =>
  queryOptions({ ...overviewAnswer(ask), select });
