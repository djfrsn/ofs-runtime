/** Made-up tasks that look finished, as the overview lists them. Every name in it is made up. */
import type { LooksFinishedView } from "../../../src/ui/server/api/near-match-types.ts";
import { madeUpId, minutesAgo } from "./made-up.ts";

const DAY = 24 * 60;

/** Name, title, the lines that match of how many, the commit, and how many days ago it was found. */
const TASKS: readonly [string, string, number, number, string, number][] = [
  ["search-index", "Build the search index at night", 41, 42, "7c03e9a1", 3],
  ["gift-message", "Let a customer add a gift message", 24, 25, "4d9a1165", 4],
  ["tax-rounding", "Round the tax on each line", 47, 50, "1be7c9e2", 5],
  ["order-export", "Export the orders of a month", 37, 42, "77fa2105", 6],
  ["photo-links", "Keep a photo's link when it moves", 30, 42, "c0a3f4e8", 8],
  [
    "cart-memory",
    "Forget a cart nobody opened for a week",
    26,
    42,
    "5e2b70c3",
    1,
  ],
];

export const matchCommit = (start: string) => start.padEnd(40, "0a1b2c3d4e5f");

/** That many of them, not in the order they are gone through; `from` leaves out the first. */
export const madeUpMatches = (count: number, from = 0): LooksFinishedView[] =>
  TASKS.slice(from, count)
    .map(
      (
        [name, title, matching, total, commit, days],
        at,
      ): LooksFinishedView => ({
        factory: { id: madeUpId("storefront", 0), name: "storefront" },
        id: `t-look${from + at + 1}`,
        ticket: `X-${name}`,
        name,
        title,
        status: "failed",
        match: {
          repo: "storefront",
          branch: "main",
          commit: matchCommit(commit),
          matching,
          total,
          at: minutesAgo(days * DAY),
        },
      }),
    )
    .toReversed();
