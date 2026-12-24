/** Made-up answers for the states of the section "Done autonomously". */
import type { NumbersGroupView } from "../../../../src/ui/server/api-types.ts";
import { daysOf, needed } from "./needed-seed.ts";
import {
  answersOf,
  day,
  DAYS,
  FIRST_DAY,
  group,
  inDays,
  NOW,
  numbers,
} from "./seed.ts";

/** A state of the first section: its tasks, what a person did, and the same of the period before. */
function ofNeed(
  ended: Parameters<typeof group>[1],
  need: Partial<NumbersGroupView>,
  before: { readonly tasks: number } & Partial<NumbersGroupView>,
  without: readonly number[] = [],
) {
  return answersOf((range, split) => {
    const total = group("", ended, need);
    const known = numbers(range, split, {
      tasks: total.tasks,
      total,
      groups: split === "none" ? [] : [{ ...total, key: "implementer" }],
      days: daysOf(
        NOW,
        DAYS[range] === 0 ? FIRST_DAY + 1 : DAYS[range],
        inDays(total),
        without,
      ),
    });
    if (known.previous === undefined) return known;
    const earlier = { ...known.previous.total, ...before };
    return {
      ...known,
      previous: {
        ...known.previous,
        tasks: before.tasks,
        total: earlier,
        days: daysOf(
          new Date(day(DAYS[range])),
          DAYS[range],
          inDays(earlier),
          [3, 9, 17, 24],
        ),
      },
    };
  });
}

/** Seven tasks: too few for a share to mean much. */
export const FEW_ENDED = ofNeed(
  { completed: 6, failed: 1, cancelled: 0 },
  needed(7, 5, { retried: 1, merge: 1 }, { rework: 1 }, 2),
  { tasks: 0, ...needed(0, 0, {}, {}, 0) },
);

/** Two days on which no task ended. */
export const DAYS_WITHOUT = ofNeed(
  { completed: 36, failed: 4, cancelled: 2 },
  needed(
    42,
    28,
    { retried: 4, limit: 2, merge: 2, take: 1 },
    { rework: 3, cancelled: 2, message: 1 },
    9,
  ),
  { tasks: 40, ...needed(40, 26, { retried: 6 }, { cancelled: 1 }, 6) },
  [3, 4],
);

export const NOBODY_NEEDED = ofNeed(
  { completed: 31, failed: 2, cancelled: 0 },
  needed(33, 31, {}, { rework: 2, cancelled: 1 }, 2),
  { tasks: 30, ...needed(30, 24, { retried: 3 }, { rework: 1 }, 5) },
);

export const BETTER = ofNeed(
  { completed: 128, failed: 10, cancelled: 8 },
  needed(
    146,
    104,
    { retried: 6, limit: 5, merge: 4, take: 2 },
    { rework: 8, cancelled: 4, message: 3 },
    17,
  ),
  {
    tasks: 140,
    ...needed(
      140,
      81,
      { retried: 11, limit: 9, merge: 7, take: 4 },
      { rework: 7, cancelled: 3, message: 2 },
      31,
    ),
  },
);

/** Worse than before, with each kind of what a person can do. */
export const WORSE = ofNeed(
  { completed: 101, failed: 20, cancelled: 6 },
  needed(
    127,
    62,
    { retried: 19, limit: 12, merge: 9, take: 4, resolved: 2, rerun: 1 },
    { rework: 5, cancelled: 3, message: 2 },
    44,
  ),
  {
    tasks: 124,
    ...needed(
      124,
      78,
      { retried: 8, limit: 7, merge: 5, take: 3 },
      { rework: 6, cancelled: 4, message: 3 },
      23,
    ),
  },
);
