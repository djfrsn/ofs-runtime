/** What the Scorers page works out of what it read. */
import { expect, test } from "vitest";
import {
  ratesOf,
  targetWords,
  totalsOf,
  trendOf,
  weeklyChart,
  weekName,
} from "./figures.ts";
import type { ScorerData, WeekData } from "./reads.ts";

const week = (passed: number, verdicts: number, at = 0): WeekData => ({
  from: new Date(Date.UTC(2026, 0, 1 + at * 7, 12)).toISOString(),
  verdicts,
  passed,
  passRate: verdicts === 0 ? null : passed / verdicts,
});

const weeks = (counts: readonly (readonly [number, number])[]) =>
  counts.map(([passed, verdicts], at) => week(passed, verdicts, at));

const scorer = (
  slug: string,
  weekly: WeekData[] | undefined,
  other: Partial<ScorerData> = {},
): ScorerData => {
  const verdicts = (weekly ?? []).reduce((sum, one) => sum + one.verdicts, 0);
  const passed = (weekly ?? []).reduce((sum, one) => sum + one.passed, 0);
  return {
    factory: { id: "shop-1" },
    slug,
    name: slug,
    validated: false,
    state: "",
    verdicts,
    passed,
    passRate: verdicts === 0 ? null : passed / verdicts,
    last: [],
    ...(weekly !== undefined && { weekly }),
    ...other,
  };
};

const EIGHT_UP = weeks([
  [5, 10],
  [5, 10],
  [5, 10],
  [5, 10],
  [8, 10],
  [8, 10],
  [8, 10],
  [8, 10],
]);

test("the trend is the last four weeks against the four before, in points", () => {
  expect(trendOf(scorer("up", EIGHT_UP))).toBe(30);
  expect(trendOf(scorer("down", EIGHT_UP.toReversed()))).toBe(-30);
});

test("no trend without weeks, with too few, or when a side has no verdict", () => {
  expect(trendOf(scorer("none", undefined))).toBeUndefined();
  expect(trendOf(scorer("few", EIGHT_UP.slice(0, 7)))).toBeUndefined();
  const began = weeks([
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [1, 2],
    [1, 2],
    [1, 2],
    [1, 2],
  ]);
  expect(trendOf(scorer("began", began))).toBeUndefined();
});

test("the totals weigh every verdict alike and name the lowest scorer with one", () => {
  const totals = totalsOf([
    scorer("up", EIGHT_UP, { validated: true }),
    scorer("down", EIGHT_UP.toReversed().slice(0, 4)),
    scorer("unrun", []),
  ]);
  expect(totals.verdicts).toBe(120);
  expect(totals.passRate).toBeCloseTo(84 / 120);
  expect(totals.validated).toBe(1);
  expect(totals.lowest?.slug).toBe("up");
  expect(totals.improving).toBe(1);
  expect(totals.withTrend).toBe(1);
});

test("no scorer with a verdict: no rate, and no lowest", () => {
  const totals = totalsOf([scorer("unrun", [])]);
  expect(totals.passRate).toBeNull();
  expect(totals.lowest).toBeUndefined();
  expect(totalsOf([]).verdicts).toBe(0);
});

test("a week without a verdict is a gap in the line, not a zero", () => {
  expect(
    ratesOf(
      weeks([
        [1, 2],
        [0, 0],
        [3, 3],
      ]),
    ),
  ).toEqual([50, null, 100]);
});

test("the chart has a line for each scorer with a verdict in the weeks", () => {
  const chart = weeklyChart([
    scorer("up", EIGHT_UP.slice(0, 2)),
    scorer(
      "silent",
      weeks([
        [0, 0],
        [0, 0],
      ]),
    ),
    scorer("old-server", undefined),
  ]);
  expect(chart.series).toEqual([{ label: "up", values: [50, 50] }]);
  expect(chart.categories).toHaveLength(2);
  expect(weeklyChart([]).categories).toEqual([]);
});

test("a week is named by its day; a text that is no time is left", () => {
  expect(weekName("2026-01-08T12:00:00.000Z")).toBe("Jan 8");
  expect(weekName("soon")).toBe("soon");
});

test("what a scorer scores, in words", () => {
  expect(targetWords({ kind: "task", names: [] })).toBe("the whole task");
  expect(targetWords({ kind: "workers", names: ["implementer"] })).toBe(
    "worker implementer",
  );
  expect(targetWords({ kind: "stages", names: ["plan", "review"] })).toBe(
    "stages plan, review",
  );
});
