/** Benchmark reports made from how many trials passed, without a run: what a verdict is worked out from. */
import {
  summarize,
  type BenchReport,
  type TrialRecord,
} from "../../src/measure/report.js";
import { verdictOf } from "../../src/measure/verdict.js";

interface Plan {
  name: string;
  /** Of each task, how many of its trials pass: the first ones do. */
  passed: readonly number[];
  /** What each trial cost; absent when nobody reported it. */
  costUsd?: number;
}

const TRIALS = 3;
const taskSlug = (at: number) => `task-${at + 1}`;

const trialOf = (
  { name, costUsd }: Plan,
  cell: { task: string; trial: number },
  pass: boolean,
): TrialRecord => ({
  configuration: name,
  ...cell,
  outcome: pass ? "pass" : "fail",
  ran: true,
  checks: [],
  judge: { validated: false },
  turns: 1,
  durationMs: 1_440_000,
  usage: costUsd === undefined ? {} : { costUsd },
  repos: [],
  gateAnswers: [],
  errors: [],
});

/** The record of one trial, to change it. */
export function trialAt(
  { trials }: BenchReport,
  configuration: string,
  task: string,
  trial = 1,
): TrialRecord {
  const found = trials.find(
    (t) =>
      t.configuration === configuration && t.task === task && t.trial === trial,
  );
  if (found === undefined)
    throw new Error(`no trial ${configuration}/${task}/${trial}`);
  return found;
}

/** Makes it a trial that never started: the provider refused it. */
export const refuse = (trial: TrialRecord): void => {
  Object.assign(trial, {
    outcome: "error",
    ran: false,
    reason: "the adapter reported an error on every turn",
    work: {
      turns: 1,
      toolCalls: 0,
      result: false,
      changed: false,
      signals: [],
    },
    usage: {},
  });
};

export function reportOf(
  plans: readonly Plan[],
  other: Partial<BenchReport> = {},
): BenchReport {
  const tasks = (plans[0]?.passed ?? []).map((_, at) => ({
    slug: taskSlug(at),
    title: `Task ${at + 1}`,
    selected: true,
    checks: 1,
  }));
  const configurations = plans.map(({ name }) => ({
    name,
    overrides: [],
    selected: true,
  }));
  const perTask = other.trialsPerTask ?? TRIALS;
  const records = plans.flatMap((plan) =>
    plan.passed.flatMap((passed, at) =>
      Array.from({ length: perTask }, (_, i) =>
        trialOf(plan, { task: taskSlug(at), trial: i + 1 }, i < passed),
      ),
    ),
  );
  return {
    schemaVersion: 1,
    runId: "b-verdict1",
    factory: "shop",
    suite: { slug: "core", name: "Core", target: { kind: "task" } },
    trialsPerTask: perTask,
    startedAt: "2026-01-01T00:00:00.000Z",
    endedAt: "2026-01-01T08:20:00.000Z",
    store: "bench",
    configurations,
    tasks,
    trials: records,
    summary: summarize(configurations, records),
    ...other,
  };
}

/** `[16, 3]`: sixteen tasks of which three trials pass. */
export const tasksOf = (
  ...counts: readonly [tasks: number, passed: number][]
) => counts.flatMap(([tasks, passed]) => Array<number>(tasks).fill(passed));

/** 52, 33 and 31 of 60: the first leads by more than chance allows. The last task fails in each. */
export const CLEAR: readonly Plan[] = [
  { name: "large", passed: tasksOf([16, 3], [2, 2], [2, 0]), costUsd: 5 },
  {
    name: "middle",
    passed: tasksOf([8, 3], [4, 2], [1, 1], [7, 0]),
    costUsd: 2.3,
  },
  { name: "small", passed: tasksOf([7, 3], [5, 2], [8, 0]), costUsd: 0.6 },
];

/** 50 and 48 of 60, on other tasks: the lead could go the other way. */
export const CLOSE: readonly Plan[] = [
  { name: "large", passed: tasksOf([16, 3], [1, 2], [3, 0]), costUsd: 5 },
  { name: "middle", passed: tasksOf([3, 1], [15, 3], [2, 0]), costUsd: 2 },
];

/** With its verdict, as the end of a run writes it. */
export const judged = (report: BenchReport): BenchReport => ({
  ...report,
  verdict: verdictOf(report),
});
