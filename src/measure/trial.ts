import { existsSync, renameSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import type { Actor } from "../exec/actor.js";
import type { CommandEnvRule } from "../exec/command-env.js";
import { newEvent, type PayloadMap } from "../exec/events.js";
import { Executor, type ExecutorOptions } from "../exec/executor.js";
import { rootRunId } from "../exec/ids.js";
import { taskScratchPath } from "../exec/scratch.js";
import { describeError } from "../harness/errors.js";
import { removeScratch } from "../runtime/scratch.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { providerError, recordNotRun, trialWork } from "./no-work.js";
import { benchRunDir, trialDir, trialFolder } from "./paths.js";
import type { TrialRecord, UsageTotals } from "./report.js";
import type { BenchSuite, BenchTask } from "./suite.js";
import {
  changeOf,
  changeText,
  setupTraces,
  type SetupTraces,
  type TrialChange,
} from "./trial-change.js";
import { driveRun, endTask, recordCut } from "./trial-drive.js";
import { gradeChange, touchedExam, type ExamFile } from "./trial-exam.js";
import {
  askedModels,
  machineLoad,
  trialFacts,
  type TrialIsolation,
} from "./trial-facts.js";
import { judgeCorrectness } from "./trial-judge.js";
import { keepTrial, patchFolder } from "./trial-keep.js";
import { ownPages, trialRequest } from "./trial-request.js";
import { runTrialSetup, withoutSetup, type SetupAsk } from "./trial-setup.js";
import { TrialTalk } from "./trial-talk.js";
import { TrialSetupError, TrialWorkspace } from "./trial-workspace.js";

/**
 * One benchmark trial: a copy of the starting commit with the factory's setup, the agent's run in
 * it, then its change alone graded in a second copy, then the correctness judge.
 */

export interface TrialContext {
  suite: BenchSuite;
  /** The factory with the configuration applied (and, for a worker target, the one-stage blueprint). */
  factory: EffectiveFactory;
  /** The factory as declared: its setup is run in both copies of the trial. */
  declared: EffectiveFactory;
  /** The digest of the factory as declared. */
  factoryDigest: string;
  /** Whether a task of the suite has exam files, this one or another. */
  hiddenFiles: boolean;
  /** How the agents are kept from the exam. */
  isolation: TrialIsolation;
  /** The benchmark store. */
  store: Store;
  driver: AgentDriver;
  judgeDriver?: AgentDriver;
  harnessType: string;
  checkouts: Readonly<Record<string, string>>;
  /** What the runtime sets for every command of a trial, on top of the rule below (never logged). */
  env?: NodeJS.ProcessEnv;
  /**
   * The machine's rule for the environment of a command the runtime runs (`commands.env.pass`,
   * docs/config.md): the stage checks, `openIf` and proof commands of the trial's run, the
   * factory's setup, and the benchmark task's own checks. Default: the fixed list of this process.
   */
  commands?: CommandEnvRule;
  now: () => number;
  runId: string;
  /** 1-based position of the trial in the run (names its folders). */
  index: number;
  keepWorkspaces: boolean;
  /** Whether the run writes files: then the trial keeps its own beside the report. */
  write: boolean;
  configuration: string;
  task: BenchTask;
  /** The files of the task's exam, read before the run's first agent started. */
  exam: readonly ExamFile[];
  trial: number;
  /** Stage to stop after (stage target); the entry stage too. */
  stage?: string;
  /** Who runs the benchmark: on the trial's task and its score. The gate script is the runtime. */
  actor?: Actor | undefined;
  /** The runner stops: the trial is cut before its next step. */
  stop?: AbortSignal | undefined;
  /** The runner quits at once: the trial is cut in its step. */
  quit?: AbortSignal | undefined;
}

/** A trial that is under way. */
interface TrialRun {
  ctx: TrialContext;
  record: TrialRecord;
  talk: TrialTalk;
  /** The trial's working folder: its two copies, and what is needed for a moment. */
  dir: string;
  /** The copy the agent works in. */
  workspace: TrialWorkspace;
  /** What the exam's commands wrote. */
  examOutput: string[];
  /** The agent's change, once it was read. */
  change?: TrialChange;
}

/** A trial of a configuration that could not be set up: it has no driver, and maybe no factory. */
type UnstartedTrial = Omit<TrialContext, "driver" | "factory"> &
  Partial<Pick<TrialContext, "factory">>;

/** The name of a trial's task in the benchmark store, by which a later runner finds what a crash left. */
export const trialTaskName = (runId: string, index: number): string =>
  `${runId} trial-${index}`;

function newRecord(ctx: UnstartedTrial): TrialRecord {
  const { suite, task, exam, factoryDigest, factory, isolation } = ctx;
  const record: TrialRecord = {
    configuration: ctx.configuration,
    task: task.slug,
    trial: ctx.trial,
    outcome: "error",
    ran: false,
    checks: [],
    judge: { validated: false },
    turns: 0,
    usage: {},
    repos: [],
    gateAnswers: [],
    errors: [],
    models: factory === undefined ? [] : askedModels(factory, suite),
    isolation,
    ...trialFacts({ suite, task, exam, factoryDigest }),
  };
  return record;
}

/** Where the trial keeps its files; undefined when the run writes none. */
const keptIn = (ctx: UnstartedTrial) =>
  ctx.write
    ? {
        runDir: benchRunDir(ctx.store.paths, ctx.runId),
        folder: trialFolder(ctx.index),
      }
    : undefined;

/** The record of a trial whose configuration could not be set up: kept and counted like any other. */
export function unstartedTrial(
  ctx: UnstartedTrial,
  reason: string,
): TrialRecord {
  const record = newRecord(ctx);
  notStarted(record, reason);
  keepTrial(record, { workers: {}, turns: [] }, [], keptIn(ctx));
  return record;
}

/**
 * The record of a trial that a runner which is gone had under way: kept, and counted as not run.
 * What its agent cost went with that runner, and the record says so.
 */
export function cutTrial(ctx: UnstartedTrial, reason: string): TrialRecord {
  const record = newRecord(ctx);
  record.costUnknown = true;
  recordCut(record, reason);
  keepTrial(record, { workers: {}, turns: [] }, [], keptIn(ctx));
  return record;
}

export async function runTrial(ctx: TrialContext): Promise<TrialRecord> {
  const { task, hiddenFiles, isolation } = ctx;
  const record = newRecord(ctx);
  const talk = new TrialTalk(ctx.driver);
  const keepIn = keptIn(ctx);

  let run: TrialRun;
  try {
    if (hiddenFiles && isolation.kind === "policy")
      throw new TrialSetupError(
        `the suite has hidden exam files, and this machine cannot keep an agent from reading them: ${isolation.why}`,
      );
    const dir = trialDir(ctx.store.paths, ctx.runId, ctx.index);
    if (existsSync(dir))
      throw new TrialSetupError("the trial workspace already exists");
    const workspace = await TrialWorkspace.create(
      join(dir, "agent"),
      task.refs,
      ctx.checkouts,
    );
    run = { ctx, record, talk, dir, workspace, examOutput: [] };
  } catch (error) {
    const message = describeError(error);
    notStarted(
      record,
      message,
      error instanceof TrialSetupError ? message : `setup: ${message}`,
    );
    keepTrial(record, talk, [], keepIn);
    return record;
  }

  try {
    await runAndCheck(run);
  } catch (error) {
    // Anything that breaks outside the run itself (creating the task, writing the log, ...) is
    // an error of this trial; the benchmark goes on.
    const message = describeError(error);
    record.outcome = "error";
    record.reason = message;
    record.errors.push(message);
    if (record.judge.graded !== true)
      record.judge.notRun ??= "the trial ended with an error";
  } finally {
    await clearUp(run);
  }
  keepTrial(record, talk, run.examOutput, keepIn);
  return record;
}

/** The agent never started: an error that did not run, whatever the reason. */
function notStarted(record: TrialRecord, reason: string, error = reason): void {
  record.outcome = "error";
  record.ran = false;
  record.reason = reason;
  record.errors.push(error);
  record.setup ??= { notRun: "the trial did not run" };
  record.exam = { notRun: "the trial did not run" };
  record.judge = { validated: false, notRun: "the trial did not run" };
}

/** Removes what the trial worked in; with `keepWorkspaces` the scratch folder goes beside the copies. */
async function clearUp({ ctx, dir, record }: TrialRun): Promise<void> {
  const { taskId } = record;
  if (!ctx.keepWorkspaces) {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    if (taskId !== undefined) await removeScratch(ctx.store, taskId);
    return;
  }
  if (taskId === undefined) return;
  // Where it was, the next trial's agent may read it (`src/harness/permissions-tasks.ts`).
  const scratch = taskScratchPath(ctx.store.paths, taskId, false);
  if (existsSync(scratch)) renameSync(scratch, join(dir, "scratch"));
}

async function runAndCheck(run: TrialRun): Promise<void> {
  const { ctx, record, workspace, talk } = run;
  const { store } = ctx;
  const options: ExecutorOptions = {
    factory: withoutSetup(ctx.factory),
    store,
    driver: talk,
    workspaces: workspace,
  };
  if (ctx.env) options.env = ctx.env;
  if (ctx.commands) options.commands = ctx.commands;
  if (ctx.stage !== undefined) options.stopAfterStage = ctx.stage;
  const executor = new Executor(options);
  const start: NonNullable<Parameters<Executor["createTask"]>[1]> = {
    name: trialTaskName(ctx.runId, ctx.index),
  };
  if (ctx.stage !== undefined) start.entryStage = ctx.stage;
  if (ctx.actor !== undefined) start.actor = ctx.actor;
  const created = executor.createTask(trialRequest(ctx.task), start);
  record.taskId = created.id;

  const setup = await runTrialSetup(
    setupAsk(run, created.id),
    "agent",
    workspace.dir,
  );
  record.setup = setup.setup;
  if (setup.failed !== undefined) {
    notStarted(record, setup.failed);
    endTask(ctx, created.id, `error: ${setup.failed}`);
    appendTrialEnded(ctx, created.id, record);
    return;
  }
  const traces: SetupTraces =
    setup.setup.notRun === undefined
      ? await setupTraces(workspace, join(run.dir, "reading"))
      : new Map();

  record.ran = true;
  const started = ctx.now();
  await driveRun(ctx, executor, created.id, record);
  record.durationMs = ctx.now() - started;
  if (record.machine !== undefined) record.machine.after = machineLoad();
  const final = store.getTask(created.id);
  if (final !== undefined) record.runStatus = final.status;
  collectUsage(store, created.id, record);
  if (talk.turns.length > 0) record.models = talk.models();
  const pages = ownPages(talk.toolCalls(), ctx.task.refs);
  if (pages.length > 0) record.ownPages = pages;
  record.repos = await workspace.finalState();
  await readChange(run, traces);

  await recordOutcome(run, created.id, final);
  appendTrialEnded(ctx, created.id, record);
}

function setupAsk({ ctx }: TrialRun, taskId: string): SetupAsk {
  return {
    store: ctx.store,
    taskId,
    factory: ctx.declared,
    refs: ctx.task.refs,
    commands: ctx.commands,
    env: ctx.env,
  };
}

/** The agent's change, as patches; what the setup had made is not in it, nor in `repos[].changed`. */
async function readChange(run: TrialRun, traces: SetupTraces): Promise<void> {
  const { ctx, record, workspace, dir } = run;
  const patchDir = ctx.write
    ? patchFolder(benchRunDir(ctx.store.paths, ctx.runId), ctx.index)
    : join(dir, "patches");
  const change = await changeOf(workspace, traces, {
    folder: join(dir, "reading"),
    patchDir,
  });
  run.change = change;
  record.errors.push(...change.problems);
  for (const part of workspace.parts()) {
    const repo = record.repos.find((r) => r.repo === part.key);
    if (repo !== undefined)
      repo.changed =
        change.parts.has(part.name) ||
        (repo.finalCommit !== null && repo.finalCommit !== repo.startCommit);
  }
}

/** The outcome of a run that ended: measured by the checks and the judge, not run, or why the judge did not run. */
async function recordOutcome(
  run: TrialRun,
  taskId: string,
  final: TaskRecord | undefined,
): Promise<void> {
  const { ctx, record } = run;
  if (record.cut === true) return;
  const finished =
    final !== undefined &&
    (final.status === "completed" || final.status === "failed");
  if (finished || record.timedOut === true)
    record.work = trialWork(
      ctx.store.turns(taskId),
      record.repos,
      record.durationMs,
    );
  if (record.timedOut === true) {
    // The exam still runs, for the record: how far the work was. It does not change the outcome.
    await examine(run, taskId);
    record.judge.notRun = "the trial ran out of time";
  } else if (finished && record.outcome !== "needs_human") {
    const refused = providerError(record.work);
    if (refused !== undefined) {
      // Nothing was measured: an error of the configuration, not a failed attempt of the task.
      // There is nothing for the checks or the judge to read either.
      recordNotRun(record, refused);
      record.exam = { notRun: "the trial did not run" };
    } else {
      await checkAndJudge(run, taskId, final);
    }
  } else if (record.outcome === "needs_human" || record.outcome === "error") {
    record.exam = { notRun: `the run ended as ${record.outcome}` };
    record.judge.notRun = `the run ended as ${record.outcome}`;
  }
}

function appendTrialEnded(
  ctx: TrialContext,
  taskId: string,
  record: TrialRecord,
): void {
  const payload: PayloadMap["bench.trial.ended"] = {
    runId: ctx.runId,
    suite: ctx.suite.slug,
    configuration: ctx.configuration,
    task: ctx.task.slug,
    trial: ctx.trial,
    outcome: record.outcome,
  };
  if (record.reason !== undefined) payload.reason = record.reason;
  if (record.exam?.touched !== undefined)
    payload.examTouched = record.exam.touched;
  if (record.ownPages !== undefined) payload.ownPages = record.ownPages;
  ctx.store.append(taskId, [newEvent("bench.trial.ended", payload)], {
    runId: rootRunId(taskId),
  });
}

/**
 * Grades the change in the second copy and records what the exam found. Gives the reason when the
 * change fails before a check could run.
 */
async function examine(
  run: TrialRun,
  taskId: string,
): Promise<string | undefined> {
  const { ctx, record, change, dir } = run;
  if (ctx.task.checks.length === 0) {
    record.exam = { notRun: "the task has no code checks" };
    return undefined;
  }
  if (change === undefined) throw new Error("the trial's change was not read");
  const grade = await gradeChange({
    ...setupAsk(run, taskId),
    excused: record.setup?.passedOver?.map(({ step }) => step),
    checkouts: ctx.checkouts,
    dir: join(dir, "exam"),
    task: ctx.task,
    exam: ctx.exam,
    patches: change.patches,
  });
  run.examOutput = grade.output;
  record.checks = grade.checks;
  record.exam = { setup: grade.setup };
  if (grade.failed !== undefined)
    record.exam.notRun = "the factory's setup failed on the change";
  const touched = touchedExam(ctx.exam, change.paths);
  if (touched.length > 0) record.exam.touched = touched;
  return grade.failed;
}

/** The outcome of a trial that did work: the task's checks on its change, then the judge. */
async function checkAndJudge(
  run: TrialRun,
  taskId: string,
  final: TaskRecord,
): Promise<void> {
  const { ctx, record, change } = run;
  const setupFailed = await examine(run, taskId);
  const failed = record.checks.filter((c) => !c.passed);
  if (setupFailed !== undefined) {
    record.outcome = "fail";
    record.reason = `the factory's setup, which passed on the starting commit, failed on the change: ${setupFailed}`;
  } else if (ctx.task.checks.length === 0) {
    record.outcome = "judge-only";
  } else {
    record.outcome = failed.length === 0 ? "pass" : "fail";
    if (failed.length > 0)
      record.reason = `failed checks: ${failed.map((c) => c.name).join(", ")}`;
  }
  if (final.status === "failed")
    record.errors.push(`run failed: ${final.failureReason ?? ""}`);
  record.judge = await judgeCorrectness(
    ctx,
    change === undefined ? "" : changeText(change),
    taskId,
    record,
    final.result ?? null,
  );
}

function collectUsage(store: Store, taskId: string, record: TrialRecord): void {
  const usage: UsageTotals = {};
  let turns = 0;
  for (const t of store.turns(taskId)) {
    if (t.kind === "judge") continue;
    turns += 1;
    if (t.usage?.inputTokens !== undefined)
      usage.inputTokens = (usage.inputTokens ?? 0) + t.usage.inputTokens;
    if (t.usage?.outputTokens !== undefined)
      usage.outputTokens = (usage.outputTokens ?? 0) + t.usage.outputTokens;
    if (t.usage?.costUsd !== undefined)
      usage.costUsd = (usage.costUsd ?? 0) + t.usage.costUsd;
  }
  record.turns = turns;
  record.usage = usage;
}
