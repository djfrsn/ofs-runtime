import { join } from "node:path";
import type { AgentDriver, EffectiveFactory, Json } from "../model/types.js";
import { runCommand } from "../exec/commands.js";
import { newEvent, type NewEvent, type PayloadMap } from "../exec/events.js";
import {
  Executor,
  type ExecutorOptions,
  type RunOutcome,
} from "../exec/executor.js";
import { answerGate, type GateAnswerInput } from "../exec/gates.js";
import { cancelTask, rootRunId } from "../exec/interventions.js";
import { shortId } from "../exec/ids.js";
import { describeError } from "../harness/errors.js";
import { isString } from "../load/json.js";
import type { GateRecord, Store, TaskRecord } from "../exec/store.js";
import { clip } from "./evidence.js";
import {
  judgePrompt,
  judgeUsage,
  noteJudgeTurnStarted,
  recordJudgement,
  runJudge,
} from "./judge.js";
import { providerError, recordNotRun, trialWork } from "./no-work.js";
import type {
  CheckResult,
  JudgeResult,
  TrialRecord,
  UsageTotals,
} from "./report.js";
import { judgeWorker, type ScorerLabel } from "./scorers.js";
import type { BenchSuite, BenchTask, GateScript } from "./suite.js";
import { TrialSetupError, TrialWorkspace } from "./trial-workspace.js";

/** One benchmark trial: a clean workspace, the run, the code checks, then the correctness judge. */

/** Who scripted gate answers are recorded as (`gate.answered`, channel `benchmark`). */
const SCRIPTED_BY = "benchmark-script";
const BENCH_CHANNEL = "benchmark";

const CORRECTNESS_LABELS: ScorerLabel[] = [
  {
    value: "pass",
    score: 1,
    description: "The work meets every success criterion.",
  },
  {
    value: "fail",
    score: 0,
    description:
      "The work misses at least one success criterion, or there is no evidence that it meets them.",
  },
];

const CORRECTNESS_RUBRIC = [
  "Decide whether the benchmark trial met the success criteria of its task.",
  "",
  "Judge the change itself (the diff) against each criterion. The agent's own claims are not evidence;",
  "the code checks, when there are any, are. Choose `pass` only when every criterion is met.",
].join("\n");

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
  env?: NodeJS.ProcessEnv;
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
    if (!ctx.keepWorkspaces) await workspace.remove();
  }
  return record;
}

async function runAndCheck(
  ctx: TrialContext,
  workspace: TrialWorkspace,
  record: TrialRecord,
): Promise<void> {
  const { store, task } = ctx;
  const options: ExecutorOptions = {
    factory: ctx.factory,
    store,
    driver: ctx.driver,
    workspaces: workspace,
  };
  if (ctx.env) options.env = ctx.env;
  if (ctx.stage !== undefined) options.stopAfterStage = ctx.stage;
  const executor = new Executor(options);
  const created = executor.createTask(
    task.prompt,
    ctx.stage !== undefined ? { entryStage: ctx.stage } : {},
  );
  record.taskId = created.id;
  record.ran = true;

  const started = ctx.now();
  let outcome: RunOutcome | undefined;
  try {
    for (let guard = 0; guard < 200; guard += 1) {
      outcome = await executor.run(created.id);
      if (outcome.status !== "waiting_gate") break;
      const [gate] = outcome.openGates;
      if (gate === undefined)
        throw new Error(`task ${created.id} waits on a gate, but none is open`);
      const script = scriptFor(task, gate);
      if (script === undefined) {
        record.outcome = "needs_human";
        record.openGate = { stage: gate.stage, gate: gate.gate };
        record.reason = `gate ${gate.stage}/${gate.gate} opened and the task has no scripted answer`;
        cancelTask(store, created.id, {
          by: SCRIPTED_BY,
          channel: BENCH_CHANNEL,
          reason: `needs_human: ${record.reason}`,
        });
        break;
      }
      const input = answerInput(gate, script);
      answerGate(store, gate.id, input, SCRIPTED_BY);
      record.gateAnswers.push({
        stage: gate.stage,
        gate: gate.gate,
        answer: input.choice ?? input.text ?? "",
      });
    }
  } catch (error) {
    const message = describeError(error);
    record.outcome = "error";
    record.reason = message;
    record.errors.push(message);
    const current = store.getTask(created.id);
    if (
      current &&
      !["completed", "failed", "cancelled"].includes(current.status)
    ) {
      cancelTask(store, created.id, {
        by: SCRIPTED_BY,
        channel: BENCH_CHANNEL,
        reason: `error: ${message}`,
      });
    }
  }
  record.durationMs = ctx.now() - started;
  const final = store.getTask(created.id);
  if (final !== undefined) record.runStatus = final.status;
  collectUsage(store, created.id, record);
  record.repos = await workspace.finalState();

  const finished =
    final !== undefined &&
    (final.status === "completed" || final.status === "failed");
  if (finished && record.outcome !== "needs_human") {
    record.work = trialWork(
      store.turns(created.id),
      record.repos,
      record.durationMs,
    );
    const refused = providerError(record.work);
    if (refused !== undefined) {
      // Nothing was measured: an error of the configuration, not a failed attempt of the task.
      // There is nothing for the checks or the judge to read either.
      recordNotRun(record, refused);
    } else {
      await checkAndJudge(ctx, workspace, created.id, record, final);
    }
  } else if (record.outcome === "needs_human" || record.outcome === "error") {
    record.judge.notRun = `the run ended as ${record.outcome}`;
  }

  const payload: PayloadMap["bench.trial.ended"] = {
    runId: ctx.runId,
    suite: ctx.suite.slug,
    configuration: ctx.configuration,
    task: task.slug,
    trial: ctx.trial,
    outcome: record.outcome,
  };
  if (record.reason !== undefined) payload.reason = record.reason;
  const ended: NewEvent = newEvent("bench.trial.ended", payload);
  store.append(created.id, [ended], { runId: rootRunId(created.id) });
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
  record.judge = await judge(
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
      env: {
        ...process.env,
        ...ctx.env,
        OFS_TASK_ID: taskId,
        OFS_BENCH_TASK: ctx.task.slug,
      },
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

function lastReply(store: Store, taskId: string): string {
  const turns = store.turns(taskId).filter((t) => t.kind === "stage");
  return turns[turns.length - 1]?.text ?? "";
}

async function judge(
  ctx: TrialContext,
  workspace: TrialWorkspace,
  taskId: string,
  record: TrialRecord,
  result: Json,
): Promise<JudgeResult> {
  const out: JudgeResult = { validated: false };
  if (!ctx.judgeDriver) {
    out.notRun = "no judge driver";
    return out;
  }
  const model = ctx.suite.judgeModel;
  if (model === undefined) {
    out.notRun =
      "no judge model: set correctnessScorer.model on the suite or scorerDefaults.model";
    return out;
  }
  out.model = model;
  const checks =
    record.checks.length === 0
      ? ["(This task has no code checks.)"]
      : record.checks.flatMap((c) => [
          `- \`${c.name}\` (\`${c.command}\`): ${c.passed ? "passed" : `failed, exit ${c.exitCode ?? "none"}${c.timedOut ? ", timed out" : ""}`}`,
          "```text",
          clip(c.outputTail, 3000),
          "```",
        ]);
  const evidence = [
    `### Task: ${ctx.task.title}`,
    "```text",
    ctx.task.prompt.trim(),
    "```",
    "### Success criteria",
    ctx.task.successCriteria.trim(),
    "",
    `### Run status: ${record.runStatus ?? "unknown"}`,
    "### Code checks (run by the runtime after the agent finished)",
    ...checks,
    "",
    "### Change against the starting commit",
    "```diff",
    await workspace.diff(),
    "```",
    "### Result the agent returned",
    "```json",
    clip(JSON.stringify(result, null, 2), 4000),
    "```",
    "### The agent's last reply",
    "```text",
    clip(lastReply(ctx.store, taskId), 4000),
    "```",
  ].join("\n");
  const worker = judgeWorker({
    id: "scorer:correctness",
    model,
    harnessType: ctx.harnessType,
  });
  const sessionKey = `${taskId}:correctness:${shortId("j")}`;
  const context = {
    runId: `${taskId}/judge`,
    worker: worker.id,
    adapter: worker.harness.type,
    model,
  };
  let outcome;
  try {
    outcome = await runJudge({
      driver: ctx.judgeDriver,
      worker,
      taskId,
      sessionKey,
      prompt: judgePrompt({
        title: `Correctness of benchmark task ${ctx.task.slug}`,
        rubric: CORRECTNESS_RUBRIC,
        labels: CORRECTNESS_LABELS,
        evidence,
      }),
      labels: CORRECTNESS_LABELS.map((l) => l.value),
      maxAttempts: 2,
      scratchDir: join(ctx.store.paths.dir, "judge"),
      onTurnStarted: noteJudgeTurnStarted(ctx.store, {
        taskId,
        sessionKey,
        context,
      }),
    });
  } catch (error) {
    out.notRun = `judge error: ${describeError(error)}`;
    record.errors.push(out.notRun);
    return out;
  }
  out.usage = judgeUsage(outcome);
  const id = { scorer: "correctness (built-in)", slug: "correctness" };
  if (!outcome.ok) {
    recordJudgement(ctx.store, {
      taskId,
      sessionKey,
      context,
      id,
      target: { kind: "task" },
      outcome,
    });
    out.notRun = outcome.reason;
    return out;
  }
  // The judge accepts only the values of CORRECTNESS_LABELS.
  const label = outcome.verdict.label === "pass" ? "pass" : "fail";
  out.label = label;
  out.passed = label === "pass";
  out.reason = outcome.verdict.reason;
  recordJudgement(ctx.store, {
    taskId,
    sessionKey,
    context,
    id,
    target: { kind: "task" },
    outcome,
    recorded: {
      label,
      score: label === "pass" ? 1 : 0,
      passingScore: 1,
      passed: out.passed,
      reason: out.reason,
      validated: false,
      rubricDigest: "built-in",
    },
  });
  return out;
}
