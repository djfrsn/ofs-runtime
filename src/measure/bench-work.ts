import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import type { Actor } from "../exec/actor.js";
import type { CommandEnvRule } from "../exec/command-env.js";
import type { BenchCell } from "../exec/events/benchmark.js";
import { factoryDigest } from "../exec/factory-digest.js";
import type { Store } from "../exec/store.js";
import { describeError } from "../harness/errors.js";
import { DEFAULT_HARNESS_TYPE } from "../resolve/effective.js";
import { markNotRun } from "./no-work.js";
import { benchRunDir } from "./paths.js";
import {
  summarize,
  type BenchReport,
  type BenchRunFacts,
  type TrialRecord,
} from "./report.js";
import { writeReport, type ReportFiles } from "./report-files.js";
import { MeasureError } from "./scorers.js";
import {
  applyConfiguration,
  assertStage,
  loadSuite,
  workerTargetFactory,
  type BenchConfiguration,
  type BenchSuite,
} from "./suite.js";
import { verdictOf } from "./verdict.js";
import {
  cutTrial,
  runTrial,
  unstartedTrial,
  type TrialContext,
} from "./trial.js";
import { readExamFiles, type ExamFile } from "./trial-exam.js";
import type { TaskToCheck } from "./task-check.js";
import { withVersion } from "./task-version.js";
import type { TrialIsolation } from "./trial-facts.js";
import { judgeTrialAgain } from "./trial-judge-again.js";
import { keepRecord } from "./trial-keep.js";

/**
 * What the trials of one benchmark run share: the suite, its exam, a driver for each configuration
 * and the report. Who calls it decides which trial runs when (`benchmarks.ts`, and the runner).
 */

export interface BenchWorkOptions {
  factory: EffectiveFactory;
  /** Suite slug or name. */
  suite: string;
  /** The benchmark store (`openBenchStore(factory)`), never the factory's own store. */
  store: Store;
  /**
   * The driver of one configuration's trials, which it may run side by side. Called once per
   * configuration, before its first trial; `BenchWork` closes the driver. `hiddenFiles`: a task of
   * the suite has exam files, which the driver must keep its agents from.
   */
  driverFor(
    configuration: BenchConfiguration,
    hiddenFiles: boolean,
  ): AgentDriver;
  /**
   * How the agents of `driverFor` are kept from the exam; asked for a suite with exam files only,
   * of which no task starts an agent unless this says `sandbox`.
   */
  isolation?: (() => TrialIsolation) | undefined;
  /** Runs the built-in correctness judge. Owned by the caller (not closed here). Without it the judge is "not run". */
  judgeDriver?: AgentDriver;
  /** `owner/name` -> local checkout path, from the machine config. */
  checkouts: Readonly<Record<string, string>>;
  /** Only these configurations (names); the others are reported as not run. */
  configurations?: string[];
  /** Only these task slugs; the others are reported as not run. */
  tasks?: string[];
  /** Harness type that `model: <id>` selects. Default `claude-code`. */
  defaultHarnessType?: string;
  /**
   * What the runtime sets for every command of a trial: the factory's setup, the stage checks and
   * the outcome checks (never logged). It wins over `commands`, so it is never the runtime's whole environment.
   */
  env?: NodeJS.ProcessEnv;
  /** The machine's rule for the environment of those commands (`commands.env.pass`). Default: the fixed list. */
  commands?: CommandEnvRule;
  /** Clock in ms (durations and report times). Default `Date.now`. */
  now?: () => number;
  /** Keep the copies a trial worked in (for inspection). Default false: they are removed after it. */
  keepWorkspaces?: boolean;
  runId: string;
  /** Write the report and each trial's files under `factories/<id>/bench/runs/<run-id>/`. Default true. */
  write?: boolean;
  /** Who runs the benchmark, for the events of its tasks. */
  actor?: Actor | undefined;
  /** The runner stops: a trial under way is cut before its next step. */
  stop?: AbortSignal;
  /** The runner quits at once: a trial under way is cut in its step. */
  quit?: AbortSignal;
}

function selectNames(
  kind: string,
  all: string[],
  wanted: string[] | undefined,
): string[] {
  if (!wanted || wanted.length === 0) return all;
  const unknown = wanted.filter((w) => !all.includes(w));
  if (unknown.length > 0)
    throw new MeasureError(
      `unknown ${kind}: ${unknown.join(", ")} (${kind}s: ${all.join(", ")})`,
    );
  return all.filter((name) => wanted.includes(name));
}

/** What the trials of a configuration run with, or why there is nothing to run them with. */
type SetUp =
  | { factory: EffectiveFactory; driver: AgentDriver }
  | { factory?: EffectiveFactory; reason: string };

type SharedContext = Omit<
  TrialContext,
  "index" | "task" | "exam" | "trial" | "factory" | "driver"
>;

/** What `finish` has to know that the records do not say. */
interface Finish {
  trials: number;
  startedAt: string;
  /** The queued run the report is of, and whether a person cancelled it. */
  run?: Omit<BenchRunFacts, "state"> & { cancelled: boolean };
}

export interface BenchRunResult {
  report: BenchReport;
  files?: ReportFiles;
}

export class BenchWork {
  readonly suite: BenchSuite;
  /** The configurations that run, in the suite's order. */
  readonly configurations: readonly string[];
  /** The tasks that run, in the suite's order. */
  readonly tasks: readonly string[];
  readonly now: () => number;
  private readonly options: BenchWorkOptions;
  /** The exam files of each task that runs, read before the first trial. */
  private readonly exams: ReadonlyMap<string, ExamFile[]>;
  /** Whether any task of the suite has some, selected or not. */
  private readonly hiddenFiles: boolean;
  private readonly isolation: TrialIsolation;
  private readonly factoryDigest: string;
  private readonly setUps = new Map<string, SetUp>();

  constructor(options: BenchWorkOptions) {
    this.options = options;
    this.now = options.now ?? Date.now;
    const suite = loadSuite(options.factory, options.suite);
    this.suite = suite;
    if (suite.target.kind === "stage")
      assertStage(options.factory, suite.target.stage);
    if (suite.target.kind === "task" && !options.factory.blueprint)
      throw new MeasureError(
        "the suite targets the whole task, but the factory has no blueprint",
      );
    this.configurations = selectNames(
      "configuration",
      suite.configurations.map((c) => c.name),
      options.configurations,
    );
    this.tasks = selectNames(
      "task",
      suite.tasks.map((t) => t.slug),
      options.tasks,
    );
    this.exams = new Map(
      suite.tasks
        .filter((t) => this.tasks.includes(t.slug))
        .map((t) => [t.slug, readExamFiles(suite.dir, t)]),
    );
    // Of the whole suite: the files of a task that is not selected lie in the same folder.
    this.hiddenFiles = suite.tasks.some((t) => t.examFiles !== undefined);
    this.isolation = this.isolationOf();
    this.factoryDigest = factoryDigest(options.factory);
  }

  /** Each task that runs with its exam, at the version its checks are looked up by. */
  versions(): TaskToCheck[] {
    return this.suite.tasks
      .filter(({ slug }) => this.tasks.includes(slug))
      .map((task) =>
        withVersion(this.suite.slug, task, this.exams.get(task.slug) ?? []),
      );
  }

  checkTrials(trials: number): void {
    if (!Number.isInteger(trials) || trials < 1)
      throw new MeasureError("trials must be a whole number >= 1");
  }

  /** How the run's agents are kept from the exam: only a suite that has one needs more than the policy. */
  private isolationOf(): TrialIsolation {
    if (!this.hiddenFiles)
      return { kind: "policy", why: "the suite has no hidden files" };
    return (
      this.options.isolation?.() ?? {
        kind: "policy",
        why: "who started the run does not say that its agents are confined",
      }
    );
  }

  /**
   * Runs one trial; `index` names its folders and is used once. A trial whose configuration cannot
   * be set up is an error of that trial.
   */
  async trial(cell: BenchCell, index: number): Promise<TrialRecord> {
    const own = this.contextOf(cell, index);
    const ready = this.setUp(cell.configuration);
    return "driver" in ready
      ? await runTrial({ ...own, ...ready })
      : unstartedTrial({ ...own, ...ready }, ready.reason);
  }

  /**
   * Asks the judge again about a trial that ended while the judge was at its usage limit, from what
   * the trial kept; false while the limit still stands.
   */
  judgeAgain(record: TrialRecord, index: number): Promise<boolean> {
    return judgeTrialAgain(this.contextOf(record, index), record);
  }

  /** The record of a trial a runner that is gone had under way. */
  cut(cell: BenchCell, index: number, reason: string): TrialRecord {
    return cutTrial(this.contextOf(cell, index), reason);
  }

  private contextOf(
    { configuration, task: slug, trial }: BenchCell,
    index: number,
  ) {
    const task = this.suite.tasks.find((t) => t.slug === slug);
    if (task === undefined)
      throw new MeasureError(`the suite has no task ${slug}`);
    const exam = this.exams.get(slug) ?? [];
    return { ...this.shared(configuration), index, task, exam, trial };
  }

  private setUp(name: string): SetUp {
    const ready = this.setUps.get(name) ?? this.makeSetUp(name);
    this.setUps.set(name, ready);
    return ready;
  }

  private makeSetUp(name: string): SetUp {
    const { options, suite } = this;
    let factory: EffectiveFactory | undefined;
    try {
      const configuration = this.configuration(name);
      factory = applyConfiguration(
        options.factory,
        configuration,
        this.harnessType,
      );
      if (suite.target.kind === "worker")
        factory = workerTargetFactory(factory, suite.target.worker);
      const driver = options.driverFor(configuration, this.hiddenFiles);
      return { factory, driver };
    } catch (error) {
      const reason = `configuration ${name}: ${describeError(error)}`;
      return factory === undefined ? { reason } : { factory, reason };
    }
  }

  private configuration(name: string): BenchConfiguration {
    const found = this.suite.configurations.find((c) => c.name === name);
    if (found === undefined)
      throw new MeasureError(`the suite has no configuration ${name}`);
    return found;
  }

  private get harnessType(): string {
    return this.options.defaultHarnessType ?? DEFAULT_HARNESS_TYPE;
  }

  /** What every trial of one configuration shares. */
  private shared(configuration: string): SharedContext {
    const { options, suite } = this;
    const context: SharedContext = {
      suite,
      hiddenFiles: this.hiddenFiles,
      isolation: this.isolation,
      declared: options.factory,
      factoryDigest: this.factoryDigest,
      store: options.store,
      harnessType: this.harnessType,
      checkouts: options.checkouts,
      now: this.now,
      runId: options.runId,
      keepWorkspaces: options.keepWorkspaces ?? false,
      write: options.write !== false,
      configuration,
      actor: options.actor,
      stop: options.stop,
      quit: options.quit,
    };
    if (options.judgeDriver) context.judgeDriver = options.judgeDriver;
    if (options.env) context.env = options.env;
    if (options.commands) context.commands = options.commands;
    if (suite.target.kind === "stage") context.stage = suite.target.stage;
    return context;
  }

  /** Closes the driver of a configuration that has no more trials. */
  async closeDriver(configuration: string): Promise<void> {
    const ready = this.setUps.get(configuration);
    this.setUps.delete(configuration);
    if (ready !== undefined && "driver" in ready) await ready.driver.close();
  }

  async close(): Promise<void> {
    await Promise.all(
      [...this.setUps.keys()].map((name) => this.closeDriver(name)),
    );
  }

  /** The report of the trials that ran, written to the run's folder. */
  finish(
    ran: readonly TrialRecord[],
    { trials, startedAt, run }: Finish,
  ): BenchRunResult {
    const { options, suite } = this;
    const records = this.inOrder([...ran, ...this.filtered()]);
    // A configuration whose every trial measured nothing did not run: an error of the configuration.
    // The files of its trials are written already, so they are written again.
    const runDir = benchRunDir(options.store.paths, options.runId);
    for (const record of markNotRun(records)) keepRecord(record, runDir);
    const configurations = suite.configurations.map((c) => ({
      name: c.name,
      overrides: c.overrides,
      selected: this.configurations.includes(c.name),
    }));
    const report: BenchReport = {
      schemaVersion: 1,
      runId: options.runId,
      factory: options.factory.name,
      suite: { slug: suite.slug, name: suite.name, target: suite.target },
      trialsPerTask: trials,
      startedAt,
      endedAt: new Date(this.now()).toISOString(),
      store: "bench",
      configurations,
      tasks: suite.tasks.map((t) => ({
        slug: t.slug,
        title: t.title,
        selected: this.tasks.includes(t.slug),
        checks: t.checks.length,
      })),
      trials: records,
      summary: summarize(configurations, records),
    };
    if (suite.judgeModel !== undefined) report.judgeModel = suite.judgeModel;
    if (run !== undefined) {
      const { cancelled, ...facts } = run;
      report.run = { ...facts, state: stateOf(report, cancelled) };
    }
    report.verdict = verdictOf(report);
    if (options.write === false) return { report };
    return { report, files: writeReport(options.store.paths, report) };
  }

  /** By configuration, task and trial, as the suite names them: trials end in any order. */
  private inOrder(records: readonly TrialRecord[]): TrialRecord[] {
    const configurations = this.suite.configurations.map((c) => c.name);
    const tasks = this.suite.tasks.map((t) => t.slug);
    return records.toSorted(
      (a, b) =>
        configurations.indexOf(a.configuration) -
          configurations.indexOf(b.configuration) ||
        tasks.indexOf(a.task) - tasks.indexOf(b.task) ||
        a.trial - b.trial,
    );
  }

  /** A record for each configuration and task that was not selected. */
  private filtered(): TrialRecord[] {
    return this.suite.configurations.flatMap(({ name }) =>
      this.suite.tasks.flatMap(({ slug }) => {
        const cell = { configuration: name, task: slug, trial: 1 };
        if (!this.configurations.includes(name))
          return [notRun(cell, "filtered: configuration not selected")];
        return this.tasks.includes(slug)
          ? []
          : [notRun(cell, "filtered: task not selected")];
      }),
    );
  }
}

/** How the run ended: a configuration that measured nothing makes it a failed one. */
function stateOf(
  { summary }: BenchReport,
  cancelled: boolean,
): BenchRunFacts["state"] {
  if (cancelled) return "cancelled";
  return summary.some((s) => s.notRunReason !== undefined)
    ? "failed"
    : "succeeded";
}

/** The record of a trial that never began, and why. */
export function notRun(cell: BenchCell, reason: string): TrialRecord {
  const { configuration, task, trial } = cell;
  return {
    configuration,
    task,
    trial,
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
