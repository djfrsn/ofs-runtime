import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import { shortId } from "../exec/ids.js";
import type { Store } from "../exec/store.js";
import { DEFAULT_HARNESS_TYPE } from "../resolve/effective.js";
import {
  summarize,
  writeReport,
  type BenchReport,
  type TrialRecord,
} from "./report.js";
import { markNotRun } from "./no-work.js";
import { MeasureError } from "./scorers.js";
import {
  applyConfiguration,
  assertStage,
  loadSuite,
  workerTargetFactory,
  type BenchConfiguration,
} from "./suite.js";
import { runTrial } from "./trial.js";

/** Running a benchmark suite (SPEC §5.8): every configuration x task x trial, then a comparison report. */

export interface RunBenchmarkOptions {
  factory: EffectiveFactory;
  /** Suite slug or name. */
  suite: string;
  /** The benchmark store (`openBenchStore(factory)`), never the factory's own store. */
  store: Store;
  /**
   * The driver of one configuration's trials. Called once per configuration that runs; the driver is
   * closed after that configuration's trials.
   */
  driverFor(configuration: BenchConfiguration): AgentDriver;
  /** Runs the built-in correctness judge. Owned by the caller (not closed here). Without it the judge is "not run". */
  judgeDriver?: AgentDriver;
  /** `owner/name` -> local checkout path, from the machine config. */
  checkouts: Readonly<Record<string, string>>;
  /** Only these configurations (names); the others are reported as not run. */
  configurations?: string[];
  /** Only these task slugs; the others are reported as not run. */
  tasks?: string[];
  /** Trials per configuration and task. Default 1. */
  trials?: number;
  /** Harness type that `model: <id>` selects. Default `claude-code`. */
  defaultHarnessType?: string;
  /** Extra environment for the agents' check commands and the outcome checks (never logged). */
  env?: NodeJS.ProcessEnv;
  /** Clock in ms (durations and report times). Default `Date.now`. */
  now?: () => number;
  /** Keep the trial worktrees (for inspection). Default false: each is removed after its trial. */
  keepWorkspaces?: boolean;
  runId?: string;
  /** Write `report.json` and `report.md` under `factories/<id>/bench/runs/<run-id>/`. Default true. */
  write?: boolean;
  onTrial?: (trial: TrialRecord) => void;
}

export interface BenchRunResult {
  report: BenchReport;
  files?: { json: string; markdown: string };
}

function selectNames(
  kind: string,
  all: string[],
  wanted: string[] | undefined,
): Set<string> {
  if (!wanted || wanted.length === 0) return new Set(all);
  const unknown = wanted.filter((w) => !all.includes(w));
  if (unknown.length > 0)
    throw new MeasureError(
      `unknown ${kind}: ${unknown.join(", ")} (${kind}s: ${all.join(", ")})`,
    );
  return new Set(wanted);
}

export async function runBenchmark(
  options: RunBenchmarkOptions,
): Promise<BenchRunResult> {
  const now = options.now ?? Date.now;
  const harnessType = options.defaultHarnessType ?? DEFAULT_HARNESS_TYPE;
  const suite = loadSuite(options.factory, options.suite);
  const trials = options.trials ?? 1;
  if (!Number.isInteger(trials) || trials < 1)
    throw new MeasureError("trials must be a whole number >= 1");
  if (suite.target.kind === "stage")
    assertStage(options.factory, suite.target.stage);
  if (suite.target.kind === "task" && !options.factory.blueprint)
    throw new MeasureError(
      "the suite targets the whole task, but the factory has no blueprint",
    );
  const configs = selectNames(
    "configuration",
    suite.configurations.map((c) => c.name),
    options.configurations,
  );
  const taskNames = selectNames(
    "task",
    suite.tasks.map((t) => t.slug),
    options.tasks,
  );
  const runId = options.runId ?? shortId("b");
  const startedAt = new Date(now()).toISOString();
  const records: TrialRecord[] = [];
  let index = 0;

  for (const configuration of suite.configurations) {
    if (!configs.has(configuration.name)) {
      for (const task of suite.tasks) {
        records.push(
          notRun(
            configuration.name,
            task.slug,
            "filtered: configuration not selected",
          ),
        );
      }
      continue;
    }
    let factory: EffectiveFactory;
    let driver: AgentDriver;
    try {
      factory = applyConfiguration(options.factory, configuration, harnessType);
      if (suite.target.kind === "worker")
        factory = workerTargetFactory(factory, suite.target.worker);
      driver = options.driverFor(configuration);
    } catch (error) {
      // A configuration that cannot be set up is an error for each of its trials, not for the run.
      const reason = `configuration ${configuration.name}: ${(error as Error).message}`;
      for (const task of suite.tasks) {
        const record = taskNames.has(task.slug)
          ? setupError(configuration.name, task.slug, reason)
          : notRun(
              configuration.name,
              task.slug,
              "filtered: task not selected",
            );
        records.push(record);
        if (record.outcome === "error") options.onTrial?.(record);
      }
      continue;
    }
    try {
      for (const task of suite.tasks) {
        if (!taskNames.has(task.slug)) {
          records.push(
            notRun(
              configuration.name,
              task.slug,
              "filtered: task not selected",
            ),
          );
          continue;
        }
        for (let trial = 1; trial <= trials; trial += 1) {
          index += 1;
          const record = await runTrial({
            suite,
            factory,
            store: options.store,
            driver,
            ...(options.judgeDriver
              ? { judgeDriver: options.judgeDriver }
              : {}),
            harnessType,
            checkouts: options.checkouts,
            ...(options.env ? { env: options.env } : {}),
            now,
            runId,
            index,
            keepWorkspaces: options.keepWorkspaces ?? false,
            configuration: configuration.name,
            task,
            trial,
            ...(suite.target.kind === "stage"
              ? { stage: suite.target.stage }
              : {}),
          });
          records.push(record);
          options.onTrial?.(record);
        }
      }
    } finally {
      await driver.close();
    }
  }

  // A configuration whose every trial measured nothing did not run: an error of the configuration.
  markNotRun(records);
  const configurations = suite.configurations.map((c) => ({
    name: c.name,
    overrides: c.overrides,
    selected: configs.has(c.name),
  }));
  const report: BenchReport = {
    schemaVersion: 1,
    runId,
    factory: options.factory.name,
    suite: { slug: suite.slug, name: suite.name, target: suite.target },
    trialsPerTask: trials,
    startedAt,
    endedAt: new Date(now()).toISOString(),
    store: "bench",
    configurations,
    tasks: suite.tasks.map((t) => ({
      slug: t.slug,
      title: t.title,
      selected: taskNames.has(t.slug),
      checks: t.checks.length,
    })),
    trials: records,
    summary: summarize(configurations, records),
  };
  if (suite.judgeModel !== undefined) report.judgeModel = suite.judgeModel;
  const result: BenchRunResult = { report };
  if (options.write !== false)
    result.files = writeReport(options.store.paths, report);
  return result;
}

function setupError(
  configuration: string,
  task: string,
  reason: string,
): TrialRecord {
  return {
    ...notRun(configuration, task, reason),
    outcome: "error",
    errors: [reason],
  };
}

function notRun(
  configuration: string,
  task: string,
  reason: string,
): TrialRecord {
  return {
    configuration,
    task,
    trial: 1,
    outcome: "not-run",
    reason,
    ran: false,
    checks: [],
    judge: { validated: false, notRun: "the trial did not run" },
    turns: 0,
    usage: {},
    repos: [],
    gateAnswers: [],
    errors: [],
  };
}
