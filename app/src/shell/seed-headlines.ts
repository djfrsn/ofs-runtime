/** What the made-up server of the frame (`seed.ts`) says of the numbers of 30 days in each state. */
import type { OverviewResponse } from "../../../src/ui/server/api-types.ts";
import {
  madeUpHeadlines,
  madeUpNumbers,
  nothingMerged,
} from "../data/made-up.ts";

/** Where they are not each factory's plain ones. */
export type SeedNumbers = "none" | "long" | "not yet" | "no";

/** The states of the frame that are about them. */
export const NUMBER_STATES: readonly [
  id: string,
  state: { readonly name: string; readonly numbers: SeedNumbers },
][] = [
  [
    "nothing-finished",
    { name: "Nothing finished in 30 days", numbers: "none" },
  ],
  ["numbers-long", { name: "Long numbers of 30 days", numbers: "long" }],
  [
    "numbers-awaited",
    { name: "The numbers of 30 days are not here yet", numbers: "not yet" },
  ],
  [
    "numbers-not-available",
    { name: "The numbers of 30 days cannot be read", numbers: "no" },
  ],
];

/** A lower bound, a count and a time as long as they come. */
const longNumbers = () => {
  const plain = madeUpNumbers(1204);
  return {
    ...plain,
    mergedCost: { ...plain.mergedCost, each: 12_345 },
    medianMs: (12 * 24 + 14) * 3_600_000,
  };
};

/** `/api/headlines` of a state; an empty answer is one that cannot be read. */
export function headlinesIn(
  numbers: SeedNumbers | undefined,
  overview: OverviewResponse,
) {
  switch (numbers) {
    case "not yet":
      return new Promise<never>(() => {});
    case "no":
      return {};
    case "none":
      return madeUpHeadlines(overview, nothingMerged);
    case "long":
      return madeUpHeadlines(overview, longNumbers);
    case undefined:
      return madeUpHeadlines(overview);
  }
}
