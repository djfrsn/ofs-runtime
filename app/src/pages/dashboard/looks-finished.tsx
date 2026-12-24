/**
 * The tasks that look finished among what waits on a person (docs/ui/dashboard.md): one as a row,
 * several as one that opens to a list and begins the way through them, the most alike first.
 */
import {
  branchOf,
  type LooksFinishedData,
  mostAlike,
  percentOf,
} from "../../data/near-match.ts";
import type { LinkRow } from "../../kit/link-list.tsx";
import { type MatchItem, MatchRows } from "../../kit/match-rows.tsx";
import { taskAddress } from "../../shell/address.ts";

interface MatchNeed extends MatchItem {
  /** It failed and was not cancelled. */
  readonly failed: boolean;
}

export type Need = LinkRow | MatchNeed;

const isMatch = (need: Need): need is MatchNeed => "percent" in need;

const needOf = (task: LooksFinishedData): MatchNeed => {
  const { factory, id, name, ticket, title, status, match } = task;
  const text = [name, ticket, title].find((word) => word) ?? id;
  return {
    id: `match-${factory.id}-${id}`,
    to: { kind: "inside", path: taskAddress(factory.id, id) },
    text,
    title: [...new Set([text, ticket, id])].filter((word) => word).join(" · "),
    code: match.commit.slice(0, 7),
    on: branchOf(match),
    percent: percentOf(match),
    of: factory.name,
    at: match.at,
    failed: status === "failed",
  };
};

/**
 * What waits, with the tasks that look finished after the rest. A failed one is asked about once:
 * as a task that looks finished, and not as a failed one too.
 */
export const withMatches = (
  needs: readonly LinkRow[],
  tasks: readonly LooksFinishedData[],
): readonly Need[] => [...needs, ...mostAlike(tasks).map(needOf)];

/** The rows of the one kind and of the other. */
export function partsOf(needs: readonly Need[]) {
  return {
    rows: needs.filter((need): need is LinkRow => !isMatch(need)),
    matches: needs.filter(isMatch),
  };
}

export const LooksFinished = (props: {
  readonly matches: ReturnType<typeof partsOf>["matches"];
  readonly now: string;
  readonly narrow: boolean;
}) => {
  const { matches, now, narrow } = props;
  const kind = matches.every(({ failed }) => failed) ? "failed tasks" : "tasks";
  return (
    <MatchRows
      items={matches}
      title={`${matches.length} ${kind} look finished`}
      now={now}
      narrow={narrow}
    />
  );
};
