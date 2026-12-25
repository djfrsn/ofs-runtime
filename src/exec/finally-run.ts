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
import {
  runShellCommand,
  type CommandOptions,
  type CommandResult,
} from "./commands.js";
import { shortDigest } from "./factory-digest.js";
import {
  FINALLY_LOG_TYPES,
  finallyEnv,
  lastEnd,
  stepStates,
  unrunSteps,
  type EndRecord,
  type FinallyContext,
  type FinallyStep,
  type StepState,
  type TaskEnd,
} from "./finally-steps.js";
import {
  newEvent,
  type FinallyOutcome,
  type NewEvent,
  type OfsEvent,
  type PayloadMap,
  type TextRef,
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
  /** Asked before each step: true leaves it and the ones after it to the next process. */
  stopping?: () => boolean;
}

/** The task's branch as its log records it, or the empty string when it has none. */
function branchOf(options: { store: Store; taskId: string }): string {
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
  recordOwed(options, events, end, states);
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
    if (options.stopping?.() === true) break;
    options.onStep?.(step);
    result.ran.push(await runStep({ options, step, index, end, context, dir }));
  }
  return result;
}

/**
 * Logs the names of the steps this end has still to run, once per end and before the first of
 * them, so a process that stops or dies from here on leaves in the log what it did not start.
 */
function recordOwed(
  { store, taskId }: FinallyRunOptions,
  events: readonly OfsEvent[],
  end: EndRecord,
  states: readonly StepState[],
): void {
  const steps = states
    .filter((s) => !s.ended && !s.dangling)
    .map((s) => s.name);
  const known = events.some(
    (e) => e.type === "finally.owed" && e.payload.endSeq === end.seq,
  );
  if (known || steps.length === 0) return;
  store.append(
    taskId,
    [newEvent("finally.owed", { end: end.end, endSeq: end.seq, steps })],
    { runId: rootRunId(taskId) },
  );
}

/** The digest a finished task ran under, and the other one the factory's files have now. */
export interface OtherFiles {
  from: string;
  to: string;
}

/**
 * Logs that the steps the task's end still owed are not run, because the factory's files are not
 * the ones the task ran under. Runs nothing, and logs nothing when the log already says it.
 */
export function recordNotRun(
  store: Store,
  taskId: string,
  { from, to }: OtherFiles,
): void {
  store.transaction(() => {
    const unrun = unrunSteps(store.eventsOf(taskId, FINALLY_LOG_TYPES));
    if (unrun === undefined) return;
    const payload: PayloadMap["finally.not_run"] = {
      end: unrun.end.end,
      endSeq: unrun.end.seq,
      steps: unrun.steps,
      from,
      to,
      reason: `not started before the process that ran the task stopped, and the factory's files are not the ones the task ran under (digest ${shortDigest(from)}, now ${shortDigest(to)})`,
    };
    store.append(taskId, [newEvent("finally.not_run", payload)], {
      runId: rootRunId(taskId),
    });
  });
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
  const ran = await execStep({
    store,
    step,
    dir,
    env: buildCommandEnv(options.commands, finallyEnv(step, context)),
  });
  const ended: PayloadMap["finally.ended"] = {
    end: end.end,
    endSeq: end.seq,
    step: step.name,
    index,
    exitCode: ran.result.exitCode,
    timedOut: ran.result.timedOut,
    durationMs: ran.durationMs,
    result: ran.outcome,
    output: ran.output,
  };
  if (ran.reason !== undefined) ended.reason = ran.reason;
  const events: NewEvent[] = [newEvent("finally.ended", ended)];
  store.append(taskId, events, ctx);
  return {
    name: step.name,
    result: ran.outcome,
    exitCode: ran.result.exitCode,
    where: ran.where,
  };
}

/** What `execStep` runs: one step, in a folder, with its whole environment built. */
export interface StepExec {
  store: Store;
  step: FinallyStep;
  /** The task's workspace folder: where a step runs unless it names a `cwd`. */
  dir: string;
  env: NodeJS.ProcessEnv;
  /** Aborted: the step and what it started are killed, as at its time limit. */
  signal?: AbortSignal;
}

/** How one run of a step went: its command's result, its output kept as a blob, and why it failed. */
export interface StepRan {
  result: CommandResult;
  outcome: FinallyOutcome;
  durationMs: number;
  output: TextRef;
  /** Where the step's output is: its blob. */
  where: string;
  /** Why the step did not succeed; absent when it did. */
  reason?: string;
}

/**
 * Runs one step of `x-ofs.finally` or `x-ofs.setup` and keeps its output. Logs nothing: each list
 * records its steps in its own events, and so does a benchmark trial
 * (`src/measure/trial-setup.ts`).
 */
export async function execStep(exec: StepExec): Promise<StepRan> {
  const { store, step, dir } = exec;
  const began = store.now();
  const options: CommandOptions = {
    cwd: step.cwd ? resolve(dir, step.cwd) : dir,
    timeoutMs: step.timeoutSeconds * 1000,
    env: exec.env,
  };
  if (exec.signal !== undefined) options.signal = exec.signal;
  const result = await runShellCommand(
    shellArgv(step.shell, step.command),
    options,
  );
  const output = store.putText(result.output, { blob: true });
  const where = output.blob ?? "the event log";
  const outcome = stepOutcome(result);
  const ran: StepRan = {
    result,
    outcome,
    durationMs: store.now() - began,
    output,
    where,
  };
  const reason = stepReason(step, result, outcome, where);
  if (reason !== undefined) ran.reason = reason;
  return ran;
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

// --- the steps of `x-ofs.setup` ------------------------------------------------------------
//
// Once per task, after its workspace was prepared for the first time and before its first stage
// (docs/execution.md). A step is declared, built and run exactly as a step of `x-ofs.finally` is
// (`execStep`); only what follows differs. Each step that ran is one `setup.ran` event. A step
// that does not succeed ends the setup: the steps after it do not run and the caller fails the
// task with the reason returned here. The log is what says the setup is done, so a later run of
// the task (a gate answered, a restart of the runtime, a later visit of a stage) runs no step
// again, and a run after a crash in the middle runs only the steps with no success in the log.
// Here rather than in a module of its own, so that no command loads one more module.

/** Longest piece of a failed step's output that the task's failure reason holds, in characters. */
const REASON_TAIL_CHARS = 2000;

/** The event types `setupOwed` reads. */
const SETUP_LOG_TYPES = ["stage.started", "setup.ran"] as const;

/**
 * The steps the task still owes, in order, with their position in the list. None when the factory
 * declares none, and none once a stage started: the setup comes before the first stage, and a task
 * that started one is past it. A step that did not succeed starts the count again, so the run
 * after `ofs retry` begins at the first step.
 */
function setupOwed(
  events: readonly OfsEvent[],
  steps: readonly FinallyStep[],
): { step: FinallyStep; index: number }[] {
  if (steps.length === 0) return [];
  if (events.some((e) => e.type === "stage.started")) return [];
  const passed = new Set<string>();
  for (const event of events) {
    if (event.type !== "setup.ran") continue;
    if (event.payload.result === "success") passed.add(event.payload.step);
    else passed.clear();
  }
  return steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => !passed.has(step.name));
}

export interface SetupRunOptions {
  store: Store;
  taskId: string;
  steps: readonly FinallyStep[];
  /** The machine's rule for the environment of commands the runtime runs (docs/config.md). */
  commands: CommandEnvRule;
  /** Aborted when the task is cancelled: the step running is killed and nothing more runs. */
  signal?: AbortSignal;
  /** Asked before each step: true when the runner stops, and no other one starts. */
  stopping?: () => boolean;
  /** Called before each step runs. */
  onStep?: (step: FinallyStep) => void;
}

/** How a run of the setup ended. */
export type SetupResult =
  | { kind: "done" }
  /** A step did not succeed: the task fails with `reason`. */
  | { kind: "failed"; reason: string }
  /** The task was cancelled while a step ran (that step is not logged), or the runtime stops. */
  | { kind: "stopped" };

/** Runs the setup steps the task still owes, in order, and stops at the first that fails. */
export async function runSetupSteps(
  options: SetupRunOptions,
): Promise<SetupResult> {
  const { store, taskId } = options;
  const owed = setupOwed(
    store.eventsOf(taskId, SETUP_LOG_TYPES),
    options.steps,
  );
  if (owed.length === 0) return { kind: "done" };
  const context: FinallyContext = {
    taskId,
    branch: branchOf(options),
    end: "running",
    reason: "",
    outputs: store.outputs(taskId),
  };
  const dir = taskWorkspacePath(store.paths, taskId);
  for (const { step, index } of owed) {
    if (options.stopping?.() === true) return { kind: "stopped" };
    options.onStep?.(step);
    const exec: StepExec = {
      store,
      step,
      dir,
      env: buildCommandEnv(options.commands, finallyEnv(step, context)),
    };
    if (options.signal !== undefined) exec.signal = options.signal;
    const ran = await execStep(exec);
    if (options.signal?.aborted) return { kind: "stopped" };
    store.append(
      taskId,
      [newEvent("setup.ran", setupPayload(step, index, ran))],
      { runId: rootRunId(taskId) },
    );
    if (ran.outcome !== "success")
      return { kind: "failed", reason: setupFailureReason(step, ran) };
  }
  return { kind: "done" };
}

function setupPayload(
  step: FinallyStep,
  index: number,
  ran: StepRan,
): PayloadMap["setup.ran"] {
  const out: PayloadMap["setup.ran"] = {
    step: step.name,
    index,
    shell: step.shell,
    command: step.command,
    exitCode: ran.result.exitCode,
    timedOut: ran.result.timedOut,
    durationMs: ran.durationMs,
    result: ran.outcome,
    output: ran.output,
  };
  if (step.cwd !== undefined) out.cwd = step.cwd;
  if (ran.reason !== undefined) out.reason = ran.reason;
  return out;
}

/** The task's failure reason: the step, what happened, and the tail of its output. */
export function setupFailureReason(step: FinallyStep, ran: StepRan): string {
  const name = JSON.stringify(step.name);
  const what =
    ran.outcome === "timeout"
      ? `timed out after ${step.timeoutSeconds}s`
      : ran.outcome === "not-started"
        ? `could not be run with ${step.shell}`
        : `ended with exit code ${ran.result.exitCode}`;
  const tail = ran.result.output.trimEnd().slice(-REASON_TAIL_CHARS);
  const output =
    tail === "" ? "it wrote no output" : `the end of its output:\n${tail}`;
  return `setup step ${name} ${what}; ${output}`;
}
