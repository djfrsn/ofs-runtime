import { RUNTIME_ACTOR, type Actor } from "../exec/actor.js";
import type { Executor, RunOutcome } from "../exec/executor.js";
import { answerGate, type GateAnswerInput } from "../exec/gates.js";
import { cancelTask } from "../exec/interventions.js";
import { limitWaitOf } from "../exec/limit-wait.js";
import type { GateRecord, Store } from "../exec/store.js";
import { describeError } from "../harness/errors.js";
import { isString } from "../load/json.js";
import type { TrialRecord } from "./report.js";
import type { BenchSuite, BenchTask, GateScript } from "./suite.js";
import { TrialSetupError } from "./trial-workspace.js";

/** The run of a benchmark trial's task: to its end, to a gate nobody answers, or to the time limit. */

/** Who scripted gate answers are recorded as (`gate.answered`, channel `benchmark`). */
const SCRIPTED_BY = "benchmark-script";
const BENCH_CHANNEL = "benchmark";
/** The longest wait a timer of Node takes, in milliseconds. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;

/** What the run needs of a trial. */
interface DriveContext {
  store: Store;
  suite: Pick<BenchSuite, "timeLimitSeconds">;
  task: Pick<BenchTask, "gateAnswers">;
  actor?: Actor | undefined;
  /** The runner stops: no new step of the trial starts, and it is cut. */
  stop?: AbortSignal | undefined;
  /** The runner quits at once: the step in flight is stopped too. */
  quit?: AbortSignal | undefined;
}

/** Marks the trial as stopped before its end: it measured nothing, and is run again. */
export function recordCut(record: TrialRecord, reason: string): void {
  record.outcome = "not-run";
  record.ran = false;
  record.cut = true;
  record.reason = reason;
  record.exam = { notRun: "the trial was cut" };
  record.judge = { validated: false, notRun: "the trial was cut" };
}

/** The limit's signal, or the runner's when there is one. */
const either = (limit: AbortSignal, other: AbortSignal | undefined) =>
  other === undefined ? limit : AbortSignal.any([limit, other]);

function scriptFor(
  task: DriveContext["task"],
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

/** Cancels the trial's task when it has not ended by itself. */
export function endTask(
  ctx: Pick<DriveContext, "store">,
  taskId: string,
  reason: string,
): void {
  if (hasEnded(ctx.store, taskId)) return;
  cancelTask(ctx.store, taskId, {
    by: SCRIPTED_BY,
    channel: BENCH_CHANNEL,
    reason,
    actor: RUNTIME_ACTOR,
  });
}

function hasEnded(store: Store, taskId: string): boolean {
  const status = store.getTask(taskId)?.status;
  return (
    status === undefined ||
    ["completed", "failed", "cancelled"].includes(status)
  );
}

/**
 * Runs the task to its end, answering each gate from the task's script. A gate without a scripted
 * answer cancels the task as `needs_human`; an error cancels it as `error`; at the suite's time
 * limit the work in flight is stopped and the trial is a `fail`. A trial whose agent reaches its
 * usage limit, or that the runner stops, is cut.
 */
export async function driveRun(
  ctx: DriveContext,
  executor: Executor,
  taskId: string,
  record: TrialRecord,
): Promise<void> {
  const { store, suite } = ctx;
  const limit = new AbortController();
  const timer = setTimeout(
    () => limit.abort(),
    Math.min(suite.timeLimitSeconds * 1000, LONGEST_TIMER_MS),
  );
  const outOfTime = (): boolean =>
    limit.signal.aborted && !hasEnded(store, taskId);
  try {
    for (let guard = 0; guard < 200; guard += 1) {
      const outcome = await executor.run(taskId, {
        actor: ctx.actor,
        stop: either(limit.signal, ctx.stop),
        quit: either(limit.signal, ctx.quit),
      });
      if (outOfTime() || outcome.status !== "waiting_gate") break;
      if (!answerFromScript(ctx, taskId, outcome, record)) break;
    }
  } catch (error) {
    if (!outOfTime()) {
      const message = describeError(error);
      record.outcome = "error";
      // The agent could not be started where the trial keeps it: nothing was measured.
      if (error instanceof TrialSetupError) record.ran = false;
      record.reason = message;
      record.errors.push(message);
      endTask(ctx, taskId, `error: ${message}`);
    }
  } finally {
    clearTimeout(timer);
  }
  if (outOfTime()) {
    record.outcome = "fail";
    record.timedOut = true;
    record.reason = `out of time: the agent had not ended after ${suite.timeLimitSeconds} s, the time limit of a trial`;
    endTask(ctx, taskId, record.reason);
    return;
  }
  cutUnended(ctx, taskId, record);
}

/** Cuts a trial whose task has not ended: its agent is at a usage limit, or the runner stops. */
function cutUnended(
  ctx: DriveContext,
  taskId: string,
  record: TrialRecord,
): void {
  const task = ctx.store.getTask(taskId);
  if (task === undefined || hasEnded(ctx.store, taskId)) return;
  const limited = limitWaitOf(ctx.store, task);
  const stopped = ctx.stop?.aborted === true || ctx.quit?.aborted === true;
  if (limited !== undefined) {
    recordCut(record, `${limited.harness} reached its ${limited.what}`);
    record.limitedAgent = limited.agent;
  } else if (stopped) recordCut(record, "the runner stopped");
  else return;
  endTask(ctx, taskId, `cut: ${record.reason ?? ""}`);
}

/** Answers the first open gate from the task's script; false when the script has no answer for it. */
function answerFromScript(
  ctx: DriveContext,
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
    endTask(ctx, taskId, `needs_human: ${record.reason}`);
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
