/** What the Scorers page works out of what it read. */
import { expect, test } from "vitest";
import { costValue } from "../../kit/board-words.ts";
import {
  costNote,
  countedOf,
  ratesOf,
  samplingWords,
  scoredWords,
  shareWords,
  targetWords,
  totalsOf,
  unvalidatedWords,
  underOf,
  validatedWords,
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

const COST = {
  judgeCalls: 0,
  usd: null,
  estimatedUsd: null,
  notReported: 0,
  average: null,
};

/** A validated scorer. */
const scorer = (
  slug: string,
  weekly: WeekData[] | undefined,
  other: Partial<ScorerData> = {},
): ScorerData => ({
  factory: { id: "shop-1" },
  slug,
  name: slug,
  validated: true,
  minSamples: 20,
  minAgreement: 0.8,
  labelled: 20,
  graded: 900,
  cost: COST,
  rubricUnclear: false,
  // All time: more than the weeks hold.
  grades: { verdicts: 1000, passed: 100, passRate: 0.1, last: [] },
  ...(weekly !== undefined && { weekly }),
  ...other,
});

/** One that is not: the server gives no grade of it. */
const hidden = (slug: string, counts: number[], labelled = 0): ScorerData => {
  const { grades: _, ...rest } = scorer(slug, undefined, {
    validated: false,
    labelled,
  });
  const weekly = counts.map((verdicts, at) => ({
    from: week(0, 0, at).from,
    verdicts,
    tasks: verdicts,
  }));
  return { ...rest, weekly };
};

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
  expect(scoredWords(counted)).toBe("900 tasks scored, all time");
});

test("a scorer whose grades are hidden: its tasks are counted, and it has no rate, which is not zero", () => {
  const counted = countedOf(hidden("new", [4, 6]));
  expect(counted.passRate).toBeNull();
  expect(scoredWords(counted)).toBe("10 tasks scored in 2 weeks");
  const { weekly = [] } = hidden("new", [4, 6]);
  expect(ratesOf(weekly)).toEqual([null, null]);
});

test("weeks that do not count tasks: verdicts are said, not tasks", () => {
  const bare = weeks([[1, 1]]).map(({ tasks: _, ...one }) => one);
  const counted = countedOf(scorer("bare", bare));
  expect(scoredWords(counted)).toBe("1 verdict in 1 weeks");
});

test("weeks without a verdict: no rate, which is not a rate of zero", () => {
  expect(countedOf(scorer("silent", weeks([[0, 0]]))).passRate).toBeNull();
});

test("the totals weigh every verdict of the validated scorers alike and name the lowest of them", () => {
  const totals = totalsOf(
    data([
      scorer("high", weeks([[9, 10]])),
      scorer("low", weeks([[3, 10]])),
      scorer("silent", weeks([[0, 0]])),
      // Neither counts in the rate, though both graded tasks.
      hidden("begun", [50], 6),
      hidden("new", [50]),
    ]),
  );
  expect(totals.passRate).toBe(0.6);
  expect(totals.verdicts).toBe(20);
  expect(totals.lowest?.scorer.slug).toBe("low");
  expect(totals.lowest?.rate).toBe(0.3);
  expect([totals.validated, totals.labelled, totals.scorers]).toEqual([
    3, 1, 5,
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
  expect(unvalidatedWords(hidden("none", []))).toBe(
    "Unvalidated · 0 of 20 labelled",
  );
  expect(unvalidatedWords(hidden("some", [], 14))).toBe(
    "Unvalidated · 14 of 20 labelled",
  );
  // It has the labels: they did not agree, which the reason says.
  expect(unvalidatedWords(hidden("all", [], 21))).toBe(
    "Unvalidated · 21 labelled",
  );
});

test("the count that validated a scorer stands beside the word", () => {
  const agreement: NonNullable<ScorerData["agreement"]> = {
    n: 20,
    failed: { n: 10, agreed: 8 },
    passed: { n: 10, agreed: 10 },
    kappa: null,
    models: [],
    computedAt: "2026-01-01T00:00:00.000Z",
  };
  expect(validatedWords(scorer("one", [], { agreement }))).toBe(
    "Validated · 8 of 10 on failed tasks",
  );
  expect(shareWords(agreement.failed)).toBe("80%");
  // No label on such a task is not an agreement of zero.
  expect(shareWords({ n: 0, agreed: 0 })).toBeNull();
});

test("a cost: what was reported as a lower bound, an estimate said so, and nothing where nobody said", () => {
  const reported = {
    judgeCalls: 12,
    usd: 0.48,
    estimatedUsd: null,
    notReported: 2,
    average: { usd: 0.048, estimated: false },
  };
  expect(costValue(reported)).toBe("≥ $0.48");
  expect(costNote(reported)).toBe(
    "about $0.05 a call, 12 judge calls · 2 reported no cost",
  );
  const estimated = {
    judgeCalls: 1,
    usd: null,
    estimatedUsd: 0.1,
    notReported: 0,
    average: { usd: 0.1, estimated: true },
  };
  expect(costValue(estimated)).toBe("~$0.10");
  expect(costNote(estimated)).toBe(
    "about $0.10 a call, estimated, 1 judge call",
  );
  const silent = { ...COST, judgeCalls: 3, notReported: 3 };
  expect(costValue(silent)).toBeNull();
  expect(costNote(silent)).toBe("3 judge calls · 3 reported no cost");
  expect(costNote(COST)).toBe("No judge call yet");
  expect(costValue({ ...reported, usd: 0.001 })).toBe("under $0.01");
});
