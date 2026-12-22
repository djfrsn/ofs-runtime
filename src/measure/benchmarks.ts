import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import { shortId } from "../exec/ids.js";
import { describeError } from "../harness/errors.js";
import type { Actor } from "../exec/actor.js";
import type { CommandEnvRule } from "../exec/command-env.js";
import type { Store } from "../exec/store.js";
import { DEFAULT_HARNESS_TYPE } from "../resolve/effective.js";
import {
  summarize,
  writeReport,
  type BenchReport,
  type ReportFiles,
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
  type BenchSuite,
} from "./suite.js";
import { runTrial, type TrialContext } from "./trial.js";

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
  /**
   * What the runtime sets for every command of a trial: the stage checks and the outcome checks
   * (never logged). It wins over `commands`, so it is never the runtime's whole environment.
   */
  env?: NodeJS.ProcessEnv;
  /** The machine's rule for the environment of those commands (`commands.env.pass`). Default: the fixed list. */
  commands?: CommandEnvRule;
  /** Clock in ms (durations and report times). Default `Date.now`. */
  now?: () => number;
  /** Keep the trial worktrees (for inspection). Default false: each is removed after its trial. */
  keepWorkspaces?: boolean;
  runId?: string;
  /** Write `report.json` and `report.md` under `factories/<id>/bench/runs/<run-id>/`. Default true. */
  write?: boolean;
  onTrial?: (trial: TrialRecord) => void;
  /** Who runs the benchmark, for the events of its tasks. */
  actor?: Actor | undefined;
}

export interface BenchRunResult {
  report: BenchReport;
  files?: ReportFiles;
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

/** The state of one benchmark run, shared by its configurations. */
interface BenchRun {
  options: RunBenchmarkOptions;
  suite: BenchSuite;
  harnessType: string;
  now: () => number;
  runId: string;
  trials: number;
  taskNames: Set<string>;
  records: TrialRecord[];
  /** Trials started so far (names each trial's workspace). */
  index: number;
}

/** Checks that the suite can run on the factory with this many trials. */
function checkRunnable(
  options: RunBenchmarkOptions,
  suite: BenchSuite,
  trials: number,
): void {
  if (!Number.isInteger(trials) || trials < 1)
    throw new MeasureError("trials must be a whole number >= 1");
  if (suite.target.kind === "stage")
    assertStage(options.factory, suite.target.stage);
  if (suite.target.kind === "task" && !options.factory.blueprint)
    throw new MeasureError(
      "the suite targets the whole task, but the factory has no blueprint",
    );
}

export async function runBenchmark(
  options: RunBenchmarkOptions,
): Promise<BenchRunResult> {
  const now = options.now ?? Date.now;
  const suite = loadSuite(options.factory, options.suite);
  const trials = options.trials ?? 1;
  checkRunnable(options, suite, trials);
  const configs = selectNames(
    "configuration",
    suite.configurations.map((c) => c.name),
    options.configurations,
  );
  const run: BenchRun = {
    options,
    suite,
    harnessType: options.defaultHarnessType ?? DEFAULT_HARNESS_TYPE,
    now,
    runId: options.runId ?? shortId("b"),
    trials,
    taskNames: selectNames(
      "task",
      suite.tasks.map((t) => t.slug),
      options.tasks,
    ),
    records: [],
    index: 0,
  };
  const startedAt = new Date(now()).toISOString();

  for (const configuration of suite.configurations) {
    if (configs.has(configuration.name)) {
      await runConfiguration(run, configuration);
    } else {
      for (const task of suite.tasks) {
        run.records.push(
          notRun(
            configuration.name,
            task.slug,
            "filtered: configuration not selected",
          ),
        );
      }
    }
  }

  // A configuration whose every trial measured nothing did not run: an error of the configuration.
  markNotRun(run.records);
  const report = benchReport(run, configs, startedAt);
  const result: BenchRunResult = { report };
  if (options.write !== false)
    result.files = writeReport(options.store.paths, report);
  return result;
}

/** The trials of one selected configuration; a configuration that cannot be set up is an error for each of its trials. */
async function runConfiguration(
  run: BenchRun,
  configuration: BenchConfiguration,
): Promise<void> {
  const { options, suite } = run;
  let factory: EffectiveFactory;
  let driver: AgentDriver;
  try {
    factory = applyConfiguration(
      options.factory,
      configuration,
      run.harnessType,
    );
    if (suite.target.kind === "worker")
      factory = workerTargetFactory(factory, suite.target.worker);
    driver = options.driverFor(configuration);
  } catch (error) {
    // A configuration that cannot be set up is an error for each of its trials, not for the run.
    const reason = `configuration ${configuration.name}: ${describeError(error)}`;
    for (const task of suite.tasks) {
      const record = run.taskNames.has(task.slug)
        ? setupError(configuration.name, task.slug, reason)
        : notRun(configuration.name, task.slug, "filtered: task not selected");
      run.records.push(record);
      if (record.outcome === "error") options.onTrial?.(record);
    }
    return;
  }
  try {
    const context = trialContext(run, configuration.name, factory, driver);
    for (const task of suite.tasks) {
      if (!run.taskNames.has(task.slug)) {
        run.records.push(
          notRun(configuration.name, task.slug, "filtered: task not selected"),
        );
        continue;
      }
      for (let trial = 1; trial <= run.trials; trial += 1) {
        run.index += 1;
        const record = await runTrial({
          ...context,
          index: run.index,
          task,
          trial,
        });
        run.records.push(record);
        options.onTrial?.(record);
      }
    }
  } finally {
    await driver.close();
  }
}

/** What every trial of one configuration shares. */
function trialContext(
  run: BenchRun,
  configuration: string,
  factory: EffectiveFactory,
  driver: AgentDriver,
): Omit<TrialContext, "index" | "task" | "trial"> {
  const { options, suite } = run;
  const context: Omit<TrialContext, "index" | "task" | "trial"> = {
    suite,
    factory,
    store: options.store,
    driver,
    harnessType: run.harnessType,
    checkouts: options.checkouts,
    now: run.now,
    runId: run.runId,
    keepWorkspaces: options.keepWorkspaces ?? false,
    configuration,
    actor: options.actor,
  };
  if (options.judgeDriver) context.judgeDriver = options.judgeDriver;
  if (options.env) context.env = options.env;
  if (options.commands) context.commands = options.commands;
  if (suite.target.kind === "stage") context.stage = suite.target.stage;
  return context;
}

function benchReport(
  run: BenchRun,
  configs: Set<string>,
  startedAt: string,
): BenchReport {
  const { options, suite, records } = run;
  const configurations = suite.configurations.map((c) => ({
    name: c.name,
    overrides: c.overrides,
    selected: configs.has(c.name),
  }));
  const report: BenchReport = {
    schemaVersion: 1,
    runId: run.runId,
    factory: options.factory.name,
    suite: { slug: suite.slug, name: suite.name, target: suite.target },
    trialsPerTask: run.trials,
    startedAt,
    endedAt: new Date(run.now()).toISOString(),
    store: "bench",
    configurations,
    tasks: suite.tasks.map((t) => ({
      slug: t.slug,
      title: t.title,
      selected: run.taskNames.has(t.slug),
      checks: t.checks.length,
    })),
    trials: records,
    summary: summarize(configurations, records),
  };
  if (suite.judgeModel !== undefined) report.judgeModel = suite.judgeModel;
  return report;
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
