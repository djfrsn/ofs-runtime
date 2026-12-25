/** What follows from a benchmark run (docs/measure.md, "The verdict"), over made-up reports. */
import { expect, it } from "vitest";
import type { BenchReport, TrialRecord } from "../../src/measure/report.js";
import { renderMarkdown } from "../../src/measure/report.js";
import {
  drawTasks,
  meansOf,
  rangeOf,
} from "../../src/measure/verdict-draws.js";
import { verdictOf } from "../../src/measure/verdict.js";
import {
  CLEAR,
  CLOSE,
  judged,
  refuse,
  reportOf,
  tasksOf,
  trialAt,
} from "./verdict-kit.js";

const FACTS = {
  name: "nightly",
  factory: { commit: "a".repeat(40) },
  state: "succeeded",
  missing: 0,
} as const;

const recommended = (report: BenchReport) => {
  const { recommendation, why } = verdictOf(report);
  if (recommendation === undefined) throw new Error(why);
  return recommendation;
};

/** Gives every trial a grade of a validated scorer: by configuration. */
function grade(report: BenchReport, grades: Record<string, number>): void {
  report.quality = {
    scorer: "quality",
    adapter: "claude-code",
    model: "judge-model",
  };
  for (const trial of report.trials) {
    const given = grades[trial.configuration];
    if (given !== undefined) trial.grade = given;
  }
}

it("AC1: names the configuration that leads by more than chance allows, with the range of its lead", () => {
  const verdict = verdictOf(reportOf(CLEAR));
  expect(verdict.recommendation).toMatchObject({
    winner: "large",
    lead: { of: "large", over: "middle" },
  });
  expect(verdict.recommendation?.lead.low).toBeGreaterThan(0);
  expect(verdict.recommendation?.text).toMatch(
    /^52 of 60 trials passed, likely between \d+% and \d+%\. Its lead over middle is likely between \d+ and \d+ points of correctness\.$/,
  );
  expect(verdict.configurations[0]).toMatchObject({
    name: "large",
    passed: 52,
    counted: 60,
    overall: { value: 0.866667 },
  });
});

it("AC2: names no best one when the lead could go the other way, and says how much better each could be", () => {
  const found = recommended(reportOf(CLOSE));
  expect(found.winner).toBeUndefined();
  expect(found.lead.low).toBeLessThan(0);
  expect(found.lead.high).toBeGreaterThan(0);
  expect(found.text).toBe(
    `large passed 50 of 60 trials and middle 48 of 60. large could still be up to ${Math.round(found.lead.high * 100)} points better, or middle up to ${Math.round(-found.lead.low * 100)} points.`,
  );
});

it("without a clear winner no sentence and no line of the report names a best configuration", () => {
  // The one that is ahead is the cheapest too, and then the other one is.
  for (const costUsd of [1, 5]) {
    const report = judged(
      reportOf(
        CLOSE.map((plan) =>
          plan.name === "large" ? { ...plan, costUsd } : plan,
        ),
      ),
    );
    const said = `${JSON.stringify(report.verdict)}${renderMarkdown(report)}`;
    expect(report.verdict?.recommendation?.efficient.text).toBe(
      "The cheapest of those the run cannot tell apart: large and middle.",
    );
    expect(said).not.toMatch(/best|highest quality|worse/i);
  }
});

it("the Overall of the winner stands in the report without its cost", () => {
  expect(renderMarkdown(judged(reportOf(CLEAR)))).toContain(
    "**Highest quality**: `large` (Overall 0.87). 52 of 60",
  );
});

it("one rival that is not shown to be worse is enough for no clear winner", () => {
  // `behind` is second and behind on every task alike; `other`, the third, is ahead on some.
  const found = recommended(
    reportOf([
      { name: "large", passed: tasksOf([20, 2]) },
      { name: "behind", passed: tasksOf([16, 2], [4, 1]) },
      { name: "other", passed: tasksOf([11, 3], [9, 0]) },
    ]),
  );
  expect(found.winner).toBeUndefined();
  expect(found.lead).toMatchObject({ of: "large", over: "other" });
});

it("two that passed the very same trials are not told apart", () => {
  const passed = tasksOf([12, 3], [8, 1]);
  const found = recommended(
    reportOf([
      { name: "one", passed, costUsd: 1 },
      { name: "two", passed, costUsd: 2 },
    ]),
  );
  expect(found.winner).toBeUndefined();
  expect(found.lead).toMatchObject({ low: 0, high: 0 });
  expect(found.text).toContain("Nothing in the run tells the two apart.");
});

it("AC3: with a clear winner it is the most efficient, and a cheaper one says what it gives up", () => {
  const found = recommended(reportOf(CLEAR));
  expect(found.efficient).toMatchObject({
    name: "large",
    value: "0.87 · $5.00",
  });
  expect(found.trades).toEqual([
    "middle: 32 points lower, for 46% of the cost",
    "small: 35 points lower, for 12% of the cost",
  ]);
  expect(found.cheapest).toEqual({
    name: "small",
    value: "0.52 · $0.60",
    text: "The cheapest with at least half of its trials right: 31 of 60.",
  });
});

it("AC4: without one the cheapest that was not shown to be worse is the most efficient, in those words", () => {
  // `small` costs least and was shown to be worse.
  const found = recommended(reportOf([...CLOSE, ...CLEAR.slice(2)]));
  expect(found.winner).toBeUndefined();
  expect(found.efficient).toEqual({
    name: "middle",
    value: "0.80 · $2.00",
    text: "The cheapest of those the run cannot tell apart: large and middle.",
  });
  expect(found.trades).toEqual([]);
  expect(found.cheapest.name).toBe("small");
});

it("there is no lowest cost option when none got half of its trials right", () => {
  const found = recommended(
    reportOf([
      { name: "one", passed: tasksOf([9, 3], [11, 0]), costUsd: 1 },
      { name: "two", passed: tasksOf([2, 3], [18, 0]), costUsd: 2 },
    ]),
  );
  expect(found.cheapest).toEqual({
    text: "No configuration got at least half of its trials right.",
  });
});

it("AC5: a trial out of time counts as 0; one that never started is left out and counted in sight", () => {
  const report = reportOf(CLEAR);
  Object.assign(trialAt(report, "large", "task-19"), { timedOut: true });
  Object.assign(trialAt(report, "large", "task-20"), {
    outcome: "needs_human",
  });
  refuse(trialAt(report, "small", "task-1"));
  refuse(trialAt(report, "small", "task-20"));
  const verdict = verdictOf(report);
  expect(verdict.trials).toEqual({
    counted: 178,
    planned: 180,
    notes: [
      "1 ran out of time and scores 0",
      "1 stopped at a gate without an answer and scores 0",
      "2 never started: the provider refused",
    ],
  });
  expect(verdict.configurations.map((c) => [c.passed, c.counted])).toEqual([
    [52, 60],
    [33, 60],
    [30, 58],
  ]);
  expect(verdict.summary).toBe(
    "large passed 52 of 60 trials, middle 33 of 60 and small 30 of 58. A trial of large cost $5.00, of middle $2.30 and of small $0.60. 1 trial ran out of time and scores 0, and 2 trials never started and are left out.",
  );
  expect(renderMarkdown(judged(report))).toContain(
    "Counted trials: 178 of 180. 1 ran out of time and scores 0.",
  );
});

it("a trial that was cut and run again is one trial, by its last attempt", () => {
  const report = reportOf(CLEAR);
  const again = trialAt(report, "large", "task-1");
  const cut = {
    ...again,
    outcome: "not-run",
    ran: false,
    cut: true,
    usage: { costUsd: 0 },
  } as const;
  const whole = verdictOf(report);
  for (const trials of [
    [cut, ...report.trials],
    [...report.trials, cut],
  ])
    expect(verdictOf({ ...report, trials })).toEqual(whole);
});

it("AC9: an earlier attempt whose cost is not known makes the cost of its configuration a lower bound", () => {
  const report = reportOf(CLEAR);
  const cut: TrialRecord = {
    ...trialAt(report, "middle", "task-1"),
    outcome: "not-run",
    ran: false,
    cut: true,
    costUnknown: true,
    // What it reported before its runner was killed.
    usage: { costUsd: 3 },
  };
  const costs = (earlier: TrialRecord) =>
    verdictOf({
      ...report,
      trials: [earlier, ...report.trials],
    }).configurations.map(({ cost }) => cost);
  const note = "Not known for 1 earlier attempt";
  const least = { usd: 2.35, known: false, text: "≥ $2.35", note };
  expect(costs(cut)[1]).toEqual(least);
  expect(costs(cut).map(({ known }) => known)).toEqual([true, false, true]);
  // Cut at a usage limit: no runner was lost, and it reported no cost either.
  const { costUnknown: _lost, ...limited } = { ...cut, usage: {} };
  expect(costs(limited)[1]).toMatchObject({ known: false, note });
});

it("each configuration says how many of its trials ran out of time", () => {
  const report = reportOf(CLEAR);
  for (const task of ["task-19", "task-20"])
    trialAt(report, "large", task).timedOut = true;
  expect(
    verdictOf(report).configurations.map(({ outOfTime }) => outOfTime),
  ).toEqual([2, 0, 0]);
  expect(renderMarkdown(judged(report))).toMatch(
    /Time a trial \| Out of time \|\n(?:.*\n)\| large \|.*\| 24m \| 2 \|/,
  );
});

it("a trial that broke off or had no check is left out, and said so", () => {
  const report = reportOf(CLEAR);
  trialAt(report, "large", "task-1").outcome = "error";
  trialAt(report, "large", "task-2").outcome = "judge-only";
  expect(verdictOf(report).trials).toEqual({
    counted: 178,
    planned: 180,
    notes: ["1 broke off with an error", "1 had no check to pass"],
  });
});

it("AC6: a scorer that is not validated gives no grade: Overall is correctness alone, and says so", () => {
  const report = reportOf(CLEAR);
  for (const trial of report.trials) {
    trial.judge = { validated: false, graded: true, model: "judge-model" };
    trial.grade = 0.9;
  }
  const verdict = verdictOf(report);
  expect(verdict.overall).toBe(
    "Overall is correctness alone: the judge that graded the trials is not validated, so its grades are not shown.",
  );
  expect(JSON.stringify(verdict)).not.toMatch(/"(grade|quality|judge)"/);
  for (const { overall, correctness } of verdict.configurations)
    expect(overall).toEqual(correctness);
  expect(renderMarkdown(judged(report))).toContain(verdict.overall);
});

it("with a validated scorer Overall is the mean of the two, and each task has its grades", () => {
  const report = reportOf(CLEAR);
  grade(report, { large: 0.9, middle: 0.8, small: 0.6 });
  const model = { worker: "implementer", harness: "claude-code" };
  const ranOn = new Map([
    ["large", { ...model, asked: "judge-model" }],
    ["middle", { ...model, asked: "other-model" }],
    ["small", { ...model, harness: "codex", asked: "third-model" }],
  ]);
  for (const trial of report.trials) {
    const ran = ranOn.get(trial.configuration);
    if (ran !== undefined) trial.models = [ran];
  }
  const verdict = verdictOf(report);
  expect(verdict.quality).toEqual({ scorer: "quality", judge: "judge-model" });
  expect(verdict.overall).toBe(
    "Overall is the average of correctness and quality.",
  );
  expect(
    verdict.configurations.map((c) => [c.quality?.value, c.overall?.value]),
  ).toEqual([
    [0.9, 0.883333],
    [0.8, 0.675],
    [0.6, 0.558333],
  ]);
  expect(verdict.configurations.map(({ judge }) => judge)).toEqual([
    "Same model",
    "Same company",
    "Other company",
  ]);
  expect(verdict.tasks[0]?.cells[0]).toEqual({
    configuration: "large",
    passed: 3,
    counted: 3,
    grade: 0.9,
  });
  expect(verdict.recommendation?.text).toContain("points of Overall.");
  const markdown = renderMarkdown(judged(report));
  expect(markdown).toContain("Grades of `quality`, judge judge-model:");
  expect(markdown).toContain(
    "| Judge | Same model | Same company | Other company |",
  );
});

it("a scorer that graded no trial of one configuration decides nothing for the others", () => {
  const report = reportOf(CLEAR);
  grade(report, { large: 0.9, middle: 0.8 });
  const verdict = verdictOf(report);
  expect(verdict.quality).toBeUndefined();
  expect(JSON.stringify(verdict)).not.toContain('"grade"');
  expect(verdict.overall).toBe(
    "Overall is correctness alone: quality graded no trial of small.",
  );
});

const NONE: [string, BenchReport, RegExp][] = [
  [
    "a try-out",
    reportOf(CLEAR.slice(0, 1), {
      trialsPerTask: 1,
      run: { ...FACTS, kind: "try-out" },
    }),
    /^This is a try-out/,
  ],
  [
    "a cancelled run",
    reportOf(CLEAR, {
      run: { ...FACTS, kind: "comparison", state: "cancelled" },
    }),
    /^The run was cancelled/,
  ],
  [
    "fewer than 20 tasks",
    reportOf([
      { name: "one", passed: tasksOf([19, 3]) },
      { name: "two", passed: tasksOf([19, 0]) },
    ]),
    /^The run has 19 tasks and 3 trials for each\. With fewer than 20 tasks or 3 trials/,
  ],
  [
    "fewer than 3 trials",
    reportOf(CLEAR, { trialsPerTask: 2 }),
    /^The run has 20 tasks and 2 trials for each/,
  ],
  [
    "one configuration",
    reportOf(CLEAR.slice(0, 1)),
    /one configuration, so there is nothing to compare/,
  ],
];

it.each(NONE)(
  "AC7: %s has no recommendation and says why",
  (_, report, why) => {
    const verdict = verdictOf(report);
    expect(verdict.recommendation).toBeUndefined();
    expect(verdict.why).toMatch(why);
    // The measurements are there all the same.
    expect(verdict.configurations[0]?.counted).toBeGreaterThan(0);
    const markdown = renderMarkdown(judged(report));
    expect(markdown).toContain(`**No recommendation.** ${verdict.why ?? ""}`);
    expect(markdown).not.toContain("Most efficient");
  },
);

it("AC7: a run too small for a verdict gives no range either", () => {
  const { configurations } = verdictOf(reportOf(CLEAR, { trialsPerTask: 2 }));
  expect(configurations.map(({ correctness }) => correctness?.range)).toEqual([
    undefined,
    undefined,
    undefined,
  ]);
});

it("a configuration that measured nothing, or in too few tasks, ends the comparison", () => {
  const nothing = reportOf(CLEAR);
  nothing.trials.filter((t) => t.configuration === "small").forEach(refuse);
  expect(verdictOf(nothing)).toMatchObject({
    why: "small measured nothing: no trial of it counts.",
  });
  const little = reportOf(CLEAR);
  little.trials
    .filter((t) => t.configuration === "small" && t.task !== "task-1")
    .forEach(refuse);
  const verdict = verdictOf(little);
  expect(verdict.recommendation).toBeUndefined();
  expect(verdict.why).toMatch(
    /^The trials of small that count are of 1 task\./,
  );
});

it("AC8: the same report gives the same verdict, also after it was written and read", () => {
  const report = reportOf(CLOSE);
  const first = verdictOf(report);
  expect(verdictOf(JSON.parse(JSON.stringify(report)))).toEqual(first);
  expect(JSON.parse(JSON.stringify(first))).toEqual(first);
});

it("the ends of a range are steady: another seed moves none by more than one trial counts", () => {
  const tasks = (CLEAR[1]?.passed ?? []).map((sum) => ({ sum, of: 3 }));
  const [first, ...others] = [1, 2, 3, 4].map((seed) =>
    rangeOf(meansOf(tasks, drawTasks(tasks.length, seed))),
  );
  for (const range of others) {
    expect(Math.abs(range.low - (first?.low ?? 1))).toBeLessThan(1 / 59);
    expect(Math.abs(range.high - (first?.high ?? 1))).toBeLessThan(1 / 59);
  }
});

it("AC9: a cost that is not known for every trial is said so, and no comparison it could turn round is made", () => {
  const report = reportOf(CLOSE);
  for (const trial of report.trials)
    if (trial.configuration === "middle" && trial.trial > 1) trial.usage = {};
  const found = recommended(report);
  // A trial of `middle` cost at least $0.67, and may have cost more than the $5.00 of `large`.
  expect(verdictOf(report).configurations[1]?.cost).toMatchObject({
    known: false,
    text: "≥ $0.67",
    note: "Known for 20 of 60 trials",
  });
  const notSaid =
    "Not said: what middle costs is not known for all of its trials, and it could be the cheapest.";
  expect(found.efficient).toEqual({ text: notSaid });
  expect(found.cheapest).toEqual({ text: notSaid });
  expect(found.unknownCost).toBe(
    "What a trial of middle costs is not known for all of its trials (known for 20 of 60 trials).",
  );
  expect(renderMarkdown(judged(report))).toContain(found.unknownCost);
});

it("AC9: what is known to cost at least more does not stand in the way of the cheapest", () => {
  const report = reportOf(CLOSE);
  // `large` cost at least $3.33 a trial, which is more than the $2.00 of `middle`.
  for (const trial of report.trials)
    if (trial.configuration === "large" && trial.trial === 1) trial.usage = {};
  const found = recommended(report);
  expect(found.efficient).toEqual({
    name: "middle",
    value: "0.80 · $2.00",
    text: "The cheapest of those the run cannot tell apart: large and middle.",
  });
  expect(found.cheapest.name).toBe("middle");
  expect(found.unknownCost).toContain("large");
});

it("a clear winner of unknown cost is still the most efficient, and a cheaper one says how many points lower it is", () => {
  const report = reportOf(CLEAR);
  trialAt(report, "large", "task-1").costUnknown = true;
  const found = recommended(report);
  expect(found.efficient).toMatchObject({
    name: "large",
    text: "Every other configuration was shown to be worse.",
  });
  // What part of the cost it is nobody knows, so none is named.
  expect(found.trades).toEqual([
    "middle: 32 points lower",
    "small: 35 points lower",
  ]);
});

it("AC10: a task that failed in every configuration is marked to be checked and counts as failed", () => {
  const verdict = verdictOf(reportOf(CLEAR));
  const marked = verdict.tasks.filter(({ check }) => check === true);
  expect(marked.map(({ slug }) => slug)).toEqual(["task-19", "task-20"]);
  expect(verdict.check).toContain("Task 19 and Task 20");
  expect(verdict.configurations[0]?.counted).toBe(60);
  expect(renderMarkdown(judged(reportOf(CLEAR)))).toContain(
    "| Task 20 (check this task) | 0 of 3 | 0 of 3 | 0 of 3 |",
  );
  // One where no trial of a configuration counts did not fail in it.
  const report = reportOf(CLEAR);
  for (const trial of [1, 2, 3])
    refuse(trialAt(report, "small", "task-20", trial));
  expect(verdictOf(report).tasks[19]?.check).toBeUndefined();
});

it("a report of an earlier version has no verdict and reads as before", () => {
  const markdown = renderMarkdown(reportOf(CLEAR));
  expect(markdown).not.toContain("## Result");
  expect(markdown).toContain("## Configurations");
});
