import { join } from "node:path";
import type { AgentDriver, EffectiveFactory } from "../model/types.js";
import { RUNTIME_ACTOR, type Actor } from "../exec/actor.js";
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import { runCommand } from "../exec/commands.js";
import { newEvent, type NewEvent, type PayloadMap } from "../exec/events.js";
import {
  Executor,
  type ExecutorOptions,
  type RunOutcome,
} from "../exec/executor.js";
import { answerGate, type GateAnswerInput } from "../exec/gates.js";
import { cancelTask, rootRunId } from "../exec/interventions.js";
import { describeError } from "../harness/errors.js";
import { isString } from "../load/json.js";
import { removeScratch } from "../runtime/scratch.js";
import type { GateRecord, Store, TaskRecord } from "../exec/store.js";
import { providerError, recordNotRun, trialWork } from "./no-work.js";
import type { CheckResult, TrialRecord, UsageTotals } from "./report.js";
import type { BenchSuite, BenchTask, GateScript } from "./suite.js";
import { judgeCorrectness } from "./trial-judge.js";
import { TrialSetupError, TrialWorkspace } from "./trial-workspace.js";

/** One benchmark trial: a clean workspace, the run, the code checks, then the correctness judge. */

/** Who scripted gate answers are recorded as (`gate.answered`, channel `benchmark`). */
const SCRIPTED_BY = "benchmark-script";
const BENCH_CHANNEL = "benchmark";

export interface TrialContext {
  suite: BenchSuite;
  /** The factory with the configuration applied (and, for a worker target, the one-stage blueprint). */
  factory: EffectiveFactory;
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
   * docs/config.md): the stage checks, `openIf` and proof commands of the trial's run, and the
   * benchmark task's own checks. Default: the fixed list of this process.
   */
  commands?: CommandEnvRule;
  now: () => number;
  runId: string;
  /** 1-based position of the trial in the run (names its workspace). */
  index: number;
  keepWorkspaces: boolean;
  configuration: string;
  task: BenchTask;
  trial: number;
  /** Stage to stop after (stage target); the entry stage too. */
  stage?: string;
  /** Who runs the benchmark: on the trial's task and its score. The gate script is the runtime. */
  actor?: Actor | undefined;
}

function scriptFor(
  task: BenchTask,
  gate: GateRecord,
): GateScript | string | undefined {
  return (
    task.gateAnswers[`${gate.stage}/${gate.gate}`] ??
    task.gateAnswers[gate.gate]
  );
}

function answerInput(
  gate: GateRecord,
  script: GateScript | string,
): GateAnswerInput {
  if (!isString(script)) return { ...script, channel: BENCH_CHANNEL };
  return gate.answers
    ? { choice: script, channel: BENCH_CHANNEL }
    : { text: script, channel: BENCH_CHANNEL };
}

function tail(text: string, lines = 30): string {
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}

export async function runTrial(ctx: TrialContext): Promise<TrialRecord> {
  const record: TrialRecord = {
    configuration: ctx.configuration,
    task: ctx.task.slug,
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
  };

  let workspace: TrialWorkspace;
  try {
    workspace = await TrialWorkspace.create(
      join(ctx.store.paths.workspaces, ctx.runId, `trial-${ctx.index}`),
      ctx.task.refs,
      ctx.checkouts,
    );
  } catch (error) {
    const message = describeError(error);
    record.reason = message;
    record.errors.push(
      error instanceof TrialSetupError ? message : `setup: ${message}`,
    );
    record.judge.notRun = "the trial did not run";
    return record;
  }

  try {
    await runAndCheck(ctx, workspace, record);
  } catch (error) {
    // Anything that breaks outside the run itself (creating the task, writing the log, ...) is
    // an error of this trial; the benchmark goes on.
    const message = describeError(error);
    record.outcome = "error";
    record.reason = message;
    record.errors.push(message);
    if (record.judge.label === undefined)
      record.judge.notRun ??= "the trial ended with an error";
  } finally {
    if (!ctx.keepWorkspaces) {
      await workspace.remove();
      if (record.taskId !== undefined)
        await removeScratch(ctx.store, record.taskId);
    }
  }
  return record;
}

async function runAndCheck(
  ctx: TrialContext,
  workspace: TrialWorkspace,
  record: TrialRecord,
): Promise<void> {
  const { store } = ctx;
  const options: ExecutorOptions = {
    factory: ctx.factory,
    store,
    driver: ctx.driver,
    workspaces: workspace,
  };
  if (ctx.env) options.env = ctx.env;
  if (ctx.commands) options.commands = ctx.commands;
  if (ctx.stage !== undefined) options.stopAfterStage = ctx.stage;
  const executor = new Executor(options);
  const start: NonNullable<Parameters<Executor["createTask"]>[1]> = {};
  if (ctx.stage !== undefined) start.entryStage = ctx.stage;
  if (ctx.actor !== undefined) start.actor = ctx.actor;
  const created = executor.createTask(ctx.task.prompt, start);
  record.taskId = created.id;
  record.ran = true;

  const started = ctx.now();
  await driveRun(ctx, executor, created.id, record);
  record.durationMs = ctx.now() - started;
  const final = store.getTask(created.id);
  if (final !== undefined) record.runStatus = final.status;
  collectUsage(store, created.id, record);
  record.repos = await workspace.finalState();

  await recordOutcome(ctx, workspace, created.id, record, final);
  appendTrialEnded(ctx, created.id, record);
}

/**
 * Runs the task to its end, answering each gate from the task's script. A gate without a scripted
 * answer cancels the task as `needs_human`; an error cancels it as `error`.
 */
async function driveRun(
  ctx: TrialContext,
  executor: Executor,
  taskId: string,
  record: TrialRecord,
): Promise<void> {
  const { store } = ctx;
  try {
    for (let guard = 0; guard < 200; guard += 1) {
      const outcome = await executor.run(taskId, { actor: ctx.actor });
      if (outcome.status !== "waiting_gate") break;
      if (!answerFromScript(ctx, taskId, outcome, record)) break;
    }
  } catch (error) {
    const message = describeError(error);
    record.outcome = "error";
    record.reason = message;
    record.errors.push(message);
    const current = store.getTask(taskId);
    if (
      current &&
      !["completed", "failed", "cancelled"].includes(current.status)
    ) {
      cancelTask(store, taskId, {
        by: SCRIPTED_BY,
        channel: BENCH_CHANNEL,
        reason: `error: ${message}`,
        actor: RUNTIME_ACTOR,
      });
    }
  }
}

/** Answers the first open gate from the task's script; false when the script has no answer for it. */
function answerFromScript(
  ctx: TrialContext,
  taskId: string,
  outcome: RunOutcome,
  record: TrialRecord,
): boolean {
  const { store, task } = ctx;
  const [gate] = outcome.openGates;
  if (gate === undefined)
    throw new Error(`task ${taskId} waits on a gate, but none is open`);
  const script = scriptFor(task, gate);
  if (script === undefined) {
    record.outcome = "needs_human";
    record.openGate = { stage: gate.stage, gate: gate.gate };
    record.reason = `gate ${gate.stage}/${gate.gate} opened and the task has no scripted answer`;
    cancelTask(store, taskId, {
      by: SCRIPTED_BY,
      channel: BENCH_CHANNEL,
      reason: `needs_human: ${record.reason}`,
      actor: RUNTIME_ACTOR,
    });
    return false;
  }
  const input = answerInput(gate, script);
  input.actor = RUNTIME_ACTOR;
  answerGate(store, gate.id, input, SCRIPTED_BY);
  record.gateAnswers.push({
    stage: gate.stage,
    gate: gate.gate,
    answer: input.choice ?? input.text ?? "",
  });
  return true;
}

/** The outcome of a run that ended: measured by the checks and the judge, not run, or why the judge did not run. */
async function recordOutcome(
  ctx: TrialContext,
  workspace: TrialWorkspace,
  taskId: string,
  record: TrialRecord,
  final: TaskRecord | undefined,
): Promise<void> {
  const finished =
    final !== undefined &&
    (final.status === "completed" || final.status === "failed");
  if (finished && record.outcome !== "needs_human") {
    record.work = trialWork(
      ctx.store.turns(taskId),
      record.repos,
      record.durationMs,
    );
    const refused = providerError(record.work);
    if (refused !== undefined) {
      // Nothing was measured: an error of the configuration, not a failed attempt of the task.
      // There is nothing for the checks or the judge to read either.
      recordNotRun(record, refused);
    } else {
      await checkAndJudge(ctx, workspace, taskId, record, final);
    }
  } else if (record.outcome === "needs_human" || record.outcome === "error") {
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
  const ended: NewEvent = newEvent("bench.trial.ended", payload);
  ctx.store.append(taskId, [ended], { runId: rootRunId(taskId) });
}

/** The outcome of a trial that did work: the task's checks in the workspace, then the judge. */
async function checkAndJudge(
  ctx: TrialContext,
  workspace: TrialWorkspace,
  taskId: string,
  record: TrialRecord,
  final: TaskRecord,
): Promise<void> {
  const { task } = ctx;
  record.checks = await runChecks(ctx, workspace, taskId);
  if (task.checks.length === 0) {
    record.outcome = "judge-only";
  } else {
    const failed = record.checks.filter((c) => !c.passed);
    record.outcome = failed.length === 0 ? "pass" : "fail";
    if (failed.length > 0)
      record.reason = `failed checks: ${failed.map((c) => c.name).join(", ")}`;
  }
  if (final.status === "failed")
    record.errors.push(`run failed: ${final.failureReason ?? ""}`);
  record.judge = await judgeCorrectness(
    ctx,
    workspace,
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

async function runChecks(
  ctx: TrialContext,
  workspace: TrialWorkspace,
  taskId: string,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  for (const check of ctx.task.checks) {
    const started = Date.now();
    const run = await runCommand(check.run, {
      cwd: workspace.cwd,
      timeoutMs: check.timeoutSeconds * 1000,
      // The same cleaned environment as a stage's checks (decision 238).
      env: buildCommandEnv(ctx.commands, {
        ...ctx.env,
        OFS_TASK_ID: taskId,
        OFS_BENCH_TASK: ctx.task.slug,
      }),
    });
    const result: CheckResult = {
      name: check.name,
      command: check.run,
      passed: run.exitCode === 0,
      exitCode: run.exitCode,
      timedOut: run.timedOut,
      durationMs: Date.now() - started,
      outputTail: tail(run.output),
    };
    results.push(result);
    const { outputTail: _tail, ...rest } = result;
    ctx.store.append(
      taskId,
      [
        newEvent("bench.check.ran", {
          ...rest,
          output: ctx.store.putText(run.output, { blob: true }),
        }),
      ],
      {
        runId: rootRunId(taskId),
      },
    );
  }
  return results;
}
