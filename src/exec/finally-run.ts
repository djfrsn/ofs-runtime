/**
 * Running the steps of `x-ofs.finally` for the end a task reached (docs/execution.md).
 *
 * The steps run once per end, in order, after the event of that end is in the log. A step that
 * fails, times out or cannot be started is logged and the next step still runs; nothing here
 * changes the task's status, result or failure reason (decision 280). A step that started
 * and has no end in the log (the process died while it ran) is never run again (decision
 * 281).
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { buildCommandEnv, type CommandEnvRule } from "./command-env.js";
import { runShellCommand, type CommandResult } from "./commands.js";
import {
  finallyEnv,
  lastEnd,
  stepStates,
  type FinallyContext,
  type FinallyStep,
  type TaskEnd,
} from "./finally-steps.js";
import {
  newEvent,
  type FinallyOutcome,
  type NewEvent,
  type PayloadMap,
} from "./events.js";
import { taskWorkspacePath } from "./home.js";
import { rootRunId } from "./ids.js";
import { shellArgv } from "./shells.js";
import type { Store } from "./store.js";
import { workspaceRecord } from "./workspace-record.js";

/** What one step's run is reported as after it. */
interface FinallyStepReport {
  name: string;
  result: FinallyOutcome;
  exitCode: number | null;
  /** Where the step's output is: the blob of its `finally.ended` event. */
  where: string;
}

/** What a run of the steps did. */
export interface FinallyRunResult {
  /** The end the steps belong to, or undefined when the task is not at one. */
  end?: TaskEnd;
  /** The steps this run ran, in order. */
  ran: FinallyStepReport[];
  /** Steps of this end that started before and have no end in the log: not run again. */
  dangling: string[];
}

export interface FinallyRunOptions {
  store: Store;
  taskId: string;
  steps: readonly FinallyStep[];
  /** The machine's rule for the environment of commands the runtime runs (docs/config.md). */
  commands: CommandEnvRule;
  /** Called before each step runs, so `ofs cancel` can print it. */
  onStep?: (step: FinallyStep) => void;
}

/** The task's branch as its log records it, or the empty string when it has none. */
function branchOf(options: FinallyRunOptions): string {
  const record = workspaceRecord(options.store.events(options.taskId));
  return record?.repos[0]?.branch ?? "";
}

/**
 * Runs the steps the task's current end still owes. Does nothing when the task is not at an end
 * or when every step of that end is accounted for.
 */
export async function runFinallySteps(
  options: FinallyRunOptions,
): Promise<FinallyRunResult> {
  const { store, taskId, steps } = options;
  const events = store.events(taskId);
  const end = lastEnd(events);
  if (end === undefined || steps.length === 0) return { ran: [], dangling: [] };
  const states = stepStates(events, end.seq, steps);
  const result: FinallyRunResult = {
    end: end.end,
    ran: [],
    dangling: states.filter((s) => s.dangling).map((s) => s.name),
  };
  const context: FinallyContext = {
    taskId,
    branch: branchOf(options),
    end: end.end,
    reason: end.reason,
    outputs: store.outputs(taskId),
  };
  // The steps run in the task's workspace folder. A task cancelled before it ever ran has none
  // yet, and a step that cannot be started is not what that should look like.
  const dir = taskWorkspacePath(store.paths, taskId);
  mkdirSync(dir, { recursive: true });
  for (const [index, step] of steps.entries()) {
    const state = states[index];
    if (state === undefined || state.ended || state.dangling) continue;
    options.onStep?.(step);
    result.ran.push(await runStep({ options, step, index, end, context, dir }));
  }
  return result;
}

/** What `runStep` needs for one step of one end. */
interface StepRun {
  options: FinallyRunOptions;
  step: FinallyStep;
  index: number;
  end: { end: TaskEnd; seq: number };
  context: FinallyContext;
  /** The task's workspace folder: where a step runs unless it names a `cwd`. */
  dir: string;
}

/** Runs one step, logs its start and its end, and reports how it went. */
async function runStep(run: StepRun): Promise<FinallyStepReport> {
  const { options, step, index, end, context, dir } = run;
  const { store, taskId } = options;
  const ctx = { runId: rootRunId(taskId) };
  const started: PayloadMap["finally.started"] = {
    end: end.end,
    endSeq: end.seq,
    step: step.name,
    index,
    shell: step.shell,
    command: step.command,
  };
  if (step.cwd !== undefined) started.cwd = step.cwd;
  // Written on its own before the step starts: a log that holds it without a `finally.ended`
  // says the process died while the step ran, and that step is not run again.
  store.append(taskId, [newEvent("finally.started", started)], ctx);
  const began = store.now();
  const result = await runShellCommand(shellArgv(step.shell, step.command), {
    cwd: step.cwd ? resolve(dir, step.cwd) : dir,
    timeoutMs: step.timeoutSeconds * 1000,
    env: buildCommandEnv(options.commands, finallyEnv(step, context)),
  });
  const output = store.putText(result.output, { blob: true });
  const where = output.blob ?? "the event log";
  const outcome = stepOutcome(result);
  const ended: PayloadMap["finally.ended"] = {
    end: end.end,
    endSeq: end.seq,
    step: step.name,
    index,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    durationMs: store.now() - began,
    result: outcome,
    output,
  };
  const reason = stepReason(step, result, outcome, where);
  if (reason !== undefined) ended.reason = reason;
  const events: NewEvent[] = [newEvent("finally.ended", ended)];
  store.append(taskId, events, ctx);
  return {
    name: step.name,
    result: outcome,
    exitCode: result.exitCode,
    where,
  };
}

function stepOutcome(result: CommandResult): FinallyOutcome {
  if (result.timedOut) return "timeout";
  if (result.exitCode === null) return "not-started";
  return result.exitCode === 0 ? "success" : "fail";
}

/** Why the step did not succeed, in the words `ofs status` and the control room show. */
function stepReason(
  step: FinallyStep,
  result: CommandResult,
  outcome: FinallyOutcome,
  where: string,
): string | undefined {
  if (outcome === "success") return undefined;
  if (outcome === "timeout") {
    return `the step was killed after ${step.timeoutSeconds}s; its output is in ${where}`;
  }
  if (outcome === "not-started") {
    return `the step could not be run with ${step.shell}; the message is in ${where}`;
  }
  return `the step ended with exit code ${result.exitCode}; its output is in ${where}`;
}
