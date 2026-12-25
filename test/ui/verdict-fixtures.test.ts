/**
 * The made-up runs the Benchmarks page is drawn with say what the runtime would say of them
 * (`app/src/pages/benchmarks/verdict-said.ts`): each run is made a report again and judged.
 */
import { expect, it } from "vitest";
import {
  VERDICT_LONG,
  VERDICT_NO_QUALITY,
  VERDICT_NO_WINNER,
  VERDICT_TRY_OUT,
  VERDICT_UNKNOWN_COST,
  VERDICT_WINNER,
} from "../../app/src/pages/benchmarks/verdict-seed.ts";
import type { BenchReport, TrialRecord } from "../../src/measure/report.js";
import type { JudgeCloseness } from "../../src/measure/verdict-types.js";
import { verdictOf } from "../../src/measure/verdict.js";
import type {
  BenchCellView,
  BenchRunView,
  MeasureResponse,
} from "../../src/ui/server/api-types.js";
import { reportOf } from "../measure/verdict-kit.js";

/** A model as close to the judge, `claude-code judge-large`, as the page says. */
const RAN = {
  "Same model": { harness: "claude-code", asked: "judge-large" },
  "Same company": { harness: "claude-code", asked: "model-large" },
  "Other company": { harness: "codex", asked: "model-small" },
} satisfies Record<JudgeCloseness, { harness: string; asked: string }>;

function recordsOf(
  run: BenchRunView,
  cell: BenchCellView,
  graded: boolean,
): TrialRecord[] {
  const { configuration, task, trials } = cell;
  const { configurations = [], tasks = [] } = run.verdict ?? {};
  const judge = configurations.find((c) => c.name === configuration)?.judge;
  const grade = tasks
    .find(({ slug }) => slug === task)
    ?.cells.find((c) => c.configuration === configuration)?.grade;
  return trials.map((trial) => ({
    configuration,
    task,
    trial: trial.trial,
    outcome: trial.outcome === "pass" || !trial.ran ? "pass" : "fail",
    ran: trial.ran,
    checks: [],
    judge: { validated: false, ...(graded && { graded }) },
    turns: 1,
    ...(trial.durationMs !== null && { durationMs: trial.durationMs }),
    usage: trial.costUsd === null ? {} : { costUsd: trial.costUsd },
    repos: [],
    gateAnswers: [],
    errors: [],
    ...(trial.outOfTime && { timedOut: true }),
    ...(judge && { models: [{ worker: "implementer", ...RAN[judge] }] }),
    ...(trial.ran && grade !== undefined && { grade }),
    // What the provider refused has turns that did nothing.
    ...(!trial.ran && {
      work: {
        turns: 1,
        toolCalls: 0,
        result: false,
        changed: false,
        signals: [],
      },
    }),
  }));
}

function reportFor(run: BenchRunView, graded: boolean): BenchReport {
  const names = run.configurations.map(({ name }) => ({ name, passed: [] }));
  const trials = run.cells.flatMap((cell) => recordsOf(run, cell, graded));
  return reportOf(names, {
    trialsPerTask: run.trialsPerTask,
    tasks: run.tasks.map((task) => ({ ...task, selected: true, checks: 1 })),
    trials,
    ...(run.trialsPerTask === 1 && {
      run: {
        name: run.runId,
        factory: { commit: "a".repeat(40) },
        kind: "try-out",
        state: "succeeded",
        missing: 0,
      },
    }),
    ...(run.verdict?.quality && {
      quality: {
        scorer: run.verdict.quality.scorer,
        adapter: "claude-code",
        model: run.verdict.quality.judge,
      },
    }),
  });
}

/** The last: whether the built-in judge, which is not validated, graded the trials. */
const RUNS: [string, MeasureResponse, boolean][] = [
  ["a winner", VERDICT_WINNER, true],
  ["no winner", VERDICT_NO_WINNER, false],
  ["no quality", VERDICT_NO_QUALITY, true],
  ["a try-out", VERDICT_TRY_OUT, false],
  ["a cost that is not known", VERDICT_UNKNOWN_COST, false],
  ["a long name", VERDICT_LONG, false],
];

it.each(RUNS)(
  "the page's run with %s says what the runtime says",
  (_, { run }, graded) => {
    if (run === undefined) throw new Error("the answer has no run");
    expect(run.verdict).toEqual(verdictOf(reportFor(run, graded)));
  },
);
