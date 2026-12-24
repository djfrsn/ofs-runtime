/** The Dashboard while failed tasks look finished: one, several, and none beside them. */
import type { OverviewResponse } from "../../../../src/ui/server/api-types.ts";
import { madeUpMatches } from "../../data/made-up-matches.ts";
import type { PageState } from "../bench.ts";
import { NOTHING_WAITING, ONE_OF_EACH } from "./seed.ts";

/** As the server says it: each is among the failed tasks too. */
const looking = (
  count: number,
  among: OverviewResponse = ONE_OF_EACH,
): OverviewResponse => {
  const looksFinished = madeUpMatches(count);
  return {
    ...among,
    failed: [
      ...among.failed,
      ...looksFinished.map(({ match, status: _status, ...task }) => ({
        ...task,
        since: match.at,
        stage: "unit-tests",
        startedBy: { kind: "manual" } as const,
      })),
    ],
    looksFinished,
  };
};

export const MATCH_STATES: readonly [string, PageState][] = [
  ["looks-finished", { name: "A task looks finished", overview: looking(1) }],
  [
    "looks-finished-several",
    { name: "Six tasks look finished", overview: looking(6) },
  ],
  [
    "looks-finished-alone",
    {
      name: "Only tasks that look finished wait",
      overview: looking(2, NOTHING_WAITING),
    },
  ],
];
