/** What the Scorers page works out of what it read. */
import { expect, test } from "vitest";
import {
  countedOf,
  ratesOf,
  samplingWords,
  scoredWords,
  targetWords,
  totalsOf,
  unvalidatedWords,
  underOf,
  weeklyTrend,
} from "./figures.ts";
import type { ScorerData, WeekData } from "./reads.ts";

const week = (passed: number, verdicts: number, at = 0): WeekData => ({
  from: new Date(Date.UTC(2026, 0, 1 + at * 7, 12)).toISOString(),
  verdicts,
  passed,
  passRate: verdicts === 0 ? null : passed / verdicts,
  tasks: verdicts,
});

const weeks = (counts: readonly (readonly [number, number])[]) =>
  counts.map(([passed, verdicts], at) => week(passed, verdicts, at));

const scorer = (
  slug: string,
  weekly: WeekData[] | undefined,
  other: Partial<ScorerData> = {},
): ScorerData => ({
  factory: { id: "shop-1" },
  slug,
  name: slug,
  validated: false,
  state: "",
  // All time: more than the weeks hold.
  verdicts: 1000,
  passed: 100,
  passRate: 0.1,
  last: [],
  ...(weekly !== undefined && { weekly }),
  ...other,
});

const data = (scorers: ScorerData[]) => ({
  now: "",
  scorers,
  filesRead: true,
  tasksScored: 0,
});

const CONFIG = {
  samplingRate: 20,
  target: { kind: "stages" as const, names: ["implement", "review"] },
  passingScore: 0.75,
  labels: [],
  rubricDigest: "9f2c41d0",
  minSamples: 20,
  minAgreement: 0.8,
};

test("a scorer's numbers are of the weeks the server gives, not of all time", () => {
  const counted = countedOf(
    scorer(
      "one",
      weeks([
        [5, 10],
        [8, 10],
      ]),
    ),
  );
  expect(counted).toEqual({
    verdicts: 20,
    passed: 13,
    passRate: 0.65,
    tasks: 20,
    over: "2 weeks",
  });
  expect(scoredWords(counted)).toBe("20 tasks scored in 2 weeks");
});

test("from a server that gives no weeks they are of all time, and say so", () => {
  const counted = countedOf(scorer("old", undefined));
  expect(counted).toMatchObject({ verdicts: 1000, passRate: 0.1 });
  expect(counted.tasks).toBeUndefined();
  expect(scoredWords(counted)).toBe("1,000 verdicts, all time");
});

test("weeks that do not count tasks: verdicts are said, not tasks", () => {
  const bare = weeks([[1, 1]]).map(({ tasks: _, ...one }) => one);
  const counted = countedOf(scorer("bare", bare));
  expect(scoredWords(counted)).toBe("1 verdict in 1 weeks");
});

test("weeks without a verdict: no rate, which is not a rate of zero", () => {
  expect(countedOf(scorer("silent", weeks([[0, 0]]))).passRate).toBeNull();
});

test("the totals weigh every verdict alike and name the lowest scorer with one", () => {
  const totals = totalsOf(
    data([
      scorer("high", weeks([[9, 10]]), { validated: true }),
      scorer("low", weeks([[3, 10]]), {
        agreement: {
          n: 6,
          agreement: 0.5,
          kappa: null,
          minSamples: 20,
          minAgreement: 0.8,
        },
      }),
      scorer("silent", weeks([[0, 0]])),
    ]),
  );
  expect(totals.passRate).toBe(0.6);
  expect(totals.verdicts).toBe(20);
  expect(totals.lowest?.scorer.slug).toBe("low");
  expect(totals.lowest?.rate).toBe(0.3);
  expect([totals.validated, totals.labelled, totals.scorers]).toEqual([
    1, 1, 3,
  ]);
});

test("no scorer with a verdict: no rate, and no lowest", () => {
  const totals = totalsOf(data([scorer("silent", weeks([[0, 0]]))]));
  expect(totals.passRate).toBeNull();
  expect(totals.lowest).toBeUndefined();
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

test("the chart has a line for each scorer, in their order, and a gap where a week has no verdict", () => {
  const chart = weeklyTrend([
    scorer(
      "up",
      weeks([
        [5, 10],
        [5, 10],
      ]),
    ),
    scorer(
      "silent",
      weeks([
        [0, 0],
        [0, 0],
      ]),
    ),
    scorer("old-server", undefined),
  ]);
  expect(chart.times).toEqual(["Jan 1", "Jan 8"]);
  expect(chart.series).toEqual([
    { label: "up", values: [50, 50], dashed: true },
    { label: "silent", values: [null, null], dashed: true },
    { label: "old-server", values: [], dashed: true },
  ]);
  expect(weeklyTrend([])).toEqual({ times: [], series: [] });
});

const verdict = (target: string) => ({
  taskId: "t-one",
  target,
  passed: true,
  label: "solid",
  reason: "",
  at: "2026-01-01T00:00:00.000Z",
});

test("under a scored task: the worker or the stage its verdict is of, else the task's id", () => {
  expect(underOf(verdict("worker implementer"))).toEqual({
    label: "Worker:",
    text: "implementer",
    mono: true,
  });
  expect(underOf(verdict("stage review"))).toEqual({
    label: "Stage:",
    text: "Review",
    known: "review",
    mono: true,
  });
  expect(underOf(verdict("task"))).toEqual({ text: "t-one", mono: true });
});

test("what a scorer scores and samples, in words", () => {
  expect(targetWords({ kind: "task", names: [] })).toBe("the whole task");
  expect(targetWords({ kind: "workers", names: ["implementer"] })).toBe(
    "worker implementer",
  );
  expect(targetWords(CONFIG.target)).toBe("stages implement, review");
  expect(samplingWords(CONFIG)).toBe("Samples 20%");
  expect(samplingWords(CONFIG, true)).toBe(
    "Samples 20% of tasks at Implement and Review",
  );
  expect(
    samplingWords({ ...CONFIG, target: { kind: "task", names: [] } }, true),
  ).toBe("Samples 20% of tasks, each as a whole");
});

test("how far the labelling of an unvalidated scorer is", () => {
  expect(unvalidatedWords(scorer("none", []))).toBe("Unvalidated");
  const agreement: NonNullable<ScorerData["agreement"]> = {
    n: 14,
    agreement: 0.7,
    kappa: null,
    minSamples: 20,
    minAgreement: 0.8,
  };
  expect(unvalidatedWords(scorer("some", [], { agreement }))).toBe(
    "Unvalidated · 14 of 20 labelled",
  );
  expect(
    unvalidatedWords(
      scorer("some", [], { agreement: { ...agreement, minSamples: null } }),
    ),
  ).toBe("Unvalidated · 14 labelled");
});
