/**
 * `x-ofs.finally`: the steps the runtime runs once each time a task reaches an end, however it
 * ends (docs/execution.md). This module reads them from the blueprint — the one place they may
 * be declared (decision 278) — builds the environment of one step (decision 279), and
 * says which steps of an end the log still owes: the crash rule, which the next process that
 * looks at the factory completes.
 *
 * A step changes nothing about the task: its result is logged and the task's status, result and
 * failure reason stay what the end made them.
 */
import { join, normalize, resolve, sep } from "node:path";
import { z } from "zod";
import { AGENT_SESSION_MARKER } from "../harness/env.js";
import type { EffectiveFactory, Json, JsonObject } from "../model/types.js";
import { envValue, type StageOutputs } from "./command-stage.js";
import {
  ConfigError,
  DEFAULT_CHECK_TIMEOUT_SECONDS,
  RUN_SHELLS,
  type RunShell,
} from "./config.js";
import type { OfsEvent } from "./events.js";
import { lastEnd, type EndRecord, type TaskEnd } from "./finally-log.js";

export * from "./finally-log.js";

/** One step of `x-ofs.finally`, as the runtime runs it. */
export interface FinallyStep {
  name: string;
  shell: RunShell;
  command: string;
  /** As written; `stepFolder` says which folder it names. */
  cwd?: string;
  timeoutSeconds: number;
  /** Variable name to a literal string or exactly one reference (docs/execution.md). */
  env: Record<string, string>;
}

/**
 * Variable names a step's `env` may not set: the four the runtime owns for every step, the
 * agent-session marker (decision 222) and the runtime's home (`command-env.ts`). `ofs validate`
 * refuses them by name.
 */
export const FINALLY_RESERVED_ENV_NAMES: readonly string[] = [
  "OFS_TASK_ID",
  "OFS_TASK_BRANCH",
  "OFS_TASK_STATUS",
  "OFS_TASK_REASON",
  AGENT_SESSION_MARKER,
  "OFS_HOME",
];

/** Longest failure or cancel reason a step is given, in characters. */
const MAX_REASON_CHARS = 1000;

const StepEntry = z.looseObject({
  name: z.string().min(1),
  shell: z.enum(RUN_SHELLS),
  command: z.string().refine((c) => c.trim() !== ""),
});
const StepEnv = z.record(z.string().regex(/^[A-Za-z_]\w*$/), z.string());
const Mapping = z.record(z.string(), z.json());

/** The value as a mapping, or undefined when it is not one (a list and a scalar are not). */
function mapping(given: Json | undefined): JsonObject | undefined {
  const parsed = Mapping.safeParse(given);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The steps of the factory's blueprint, in order. `ofs validate` has already refused a step that
 * is not one; this reader refuses to guess if one reaches it.
 */
export function finallySteps(factory: EffectiveFactory): FinallyStep[] {
  return finallyStepsOf(factory.blueprint?.ext ?? {});
}

/**
 * The same from the extension fields of a blueprint object, so a caller that has the file but no
 * effective factory (`ofs start` looking for the steps an end still owes) reads the same list.
 * `finally` names no shared component, so nothing has to be resolved to read it.
 */
export function finallyStepsOf(ext: JsonObject): FinallyStep[] {
  return stepsOf(ext, "finally");
}

/** The lists of steps the blueprint may declare: at every end of a task, and once at its start. */
export type StepList = "finally" | "setup";

/**
 * The steps of `x-ofs.setup`, which runs once before a task's first stage: declared as the steps
 * of `x-ofs.finally` are, and read by the same code (docs/execution.md).
 */
export function setupSteps(factory: EffectiveFactory): FinallyStep[] {
  return stepsOf(factory.blueprint?.ext ?? {}, "setup");
}

function stepsOf(ext: JsonObject, list: StepList): FinallyStep[] {
  const x = mapping(ext["x-ofs"]);
  const given = x?.[list];
  if (given === undefined || given === null) return [];
  if (!Array.isArray(given))
    throw new ConfigError(`blueprint: x-ofs.${list} must be a list`);
  return given.map((item, i) =>
    readStep(item, `blueprint: x-ofs.${list}[${i}]`),
  );
}

function readStep(item: Json, where: string): FinallyStep {
  const entry = StepEntry.safeParse(item);
  if (!entry.success) {
    throw new ConfigError(
      `${where} needs a name, a shell (${RUN_SHELLS.join(", ")}) and a command`,
    );
  }
  const env = StepEnv.safeParse(entry.data["env"] ?? {});
  if (!env.success) throw new ConfigError(`${where}.env maps names to strings`);
  const timeout = z
    .number()
    .int()
    .min(1)
    .safeParse(entry.data["timeoutSeconds"] ?? DEFAULT_CHECK_TIMEOUT_SECONDS);
  if (!timeout.success)
    throw new ConfigError(`${where}.timeoutSeconds must be an integer >= 1`);
  const step: FinallyStep = {
    name: entry.data.name,
    shell: entry.data.shell,
    command: entry.data.command,
    timeoutSeconds: timeout.data,
    env: env.data,
  };
  const cwd = z.string().min(1).safeParse(entry.data["cwd"]);
  if (cwd.success) step.cwd = cwd.data;
  return step;
}

/**
 * The folder a step starts in: `repo`, the folder in `workspace` the task's checks run in, or
 * `workspace` itself when none is given. A `cwd` is relative to it. One that begins with the name
 * of `repo` is relative to `workspace`, as every `cwd` once was, so it names the same folder as
 * before.
 */
export function stepFolder(
  workspace: string,
  repo: string | undefined,
  cwd = ".",
): string {
  if (repo === undefined || normalize(`${cwd}/`).startsWith(repo + sep))
    return resolve(workspace, cwd);
  return resolve(join(workspace, repo), cwd);
}

/** What the runtime knows about the task when it builds a step's environment. */
export interface FinallyContext {
  taskId: string;
  /** The task's branch, or the empty string when the task has no git worktree. */
  branch: string;
  /** The branch the task's log says it lands on, or the empty string when it names none. */
  target: string;
  /** The end the task reached; `running` for a step of `x-ofs.setup`. */
  end: TaskEnd | "running";
  /** The failure or cancel reason; empty for a completed task and for a setup step. */
  reason: string;
  /** Latest outputs of each stage of this task. */
  outputs: StageOutputs;
}

/** A value that is not a string reaches the command as its JSON text, as for a command stage. */
function asText(held: Json): string {
  const text = z.string().safeParse(held);
  return text.success ? text.data : JSON.stringify(held);
}

/**
 * One value of a step's `env`. A reference to a stage that never ran, or to a key it did not
 * write, is the empty string: a cleanup step runs after any end, and most ends come before some
 * of the stages ran at all.
 */
function resolved(given: string, context: FinallyContext): string {
  const parsed = envValue(given);
  if (parsed.kind === "literal") return parsed.value;
  if (parsed.kind === "task.id") return context.taskId;
  if (parsed.kind === "task.branch") return context.branch;
  if (parsed.kind === "task.target") return context.target;
  if (parsed.kind === "invalid") return "";
  const outputs = mapping(context.outputs[parsed.stage]?.outputs);
  const held = outputs?.[parsed.key];
  return held === undefined ? "" : asText(held);
}

/**
 * The variables of one step: its own `env`, then what the runtime sets, which wins. The order is
 * the control, as it is for a command stage: a graph that reached the executor without
 * validation still cannot move `OFS_TASK_STATUS` or clear the session marker.
 */
export function finallyEnv(
  step: FinallyStep,
  context: FinallyContext,
): Record<string, string> {
  const env = new Map<string, string>();
  for (const [name, given] of Object.entries(step.env))
    env.set(name, resolved(given, context));
  env.set("OFS_TASK_ID", context.taskId);
  env.set("OFS_TASK_BRANCH", context.branch);
  env.set("OFS_TASK_STATUS", context.end);
  env.set("OFS_TASK_REASON", context.reason.slice(0, MAX_REASON_CHARS));
  env.delete(AGENT_SESSION_MARKER);
  return Object.fromEntries(env);
}

/** What the log says about one step of one end of the task. */
export interface StepState {
  name: string;
  /** The step ran and its end is in the log. */
  ended: boolean;
  /** The step started and has no end: the process died while it ran. It is not run again. */
  dangling: boolean;
}

/** What the log holds for each step of the end at `endSeq`, in the order the steps are declared. */
export function stepStates(
  events: readonly OfsEvent[],
  endSeq: number,
  steps: readonly Pick<FinallyStep, "name">[],
): StepState[] {
  const started = new Set<string>();
  const ended = new Set<string>();
  for (const event of events) {
    if (event.type === "finally.started" && event.payload.endSeq === endSeq)
      started.add(event.payload.step);
    else if (event.type === "finally.ended" && event.payload.endSeq === endSeq)
      ended.add(event.payload.step);
  }
  return steps.map((step) => ({
    name: step.name,
    ended: ended.has(step.name),
    dangling: started.has(step.name) && !ended.has(step.name),
  }));
}

/**
 * Whether the task is at an end whose steps have not all finished and can still run: the crash
 * rule. A step that started and has no end is not one — it is never run again.
 */
export function pendingFinally(
  events: readonly OfsEvent[],
  steps: readonly FinallyStep[],
): boolean {
  if (steps.length === 0) return false;
  const end = lastEnd(events);
  if (end === undefined) return false;
  return stepStates(events, end.seq, steps).some(
    (state) => !state.ended && !state.dangling,
  );
}

/**
 * The steps the log says the task's end owed (`finally.owed`) that never started, while no
 * `finally.not_run` of that end says so yet; undefined when there are none. Read from the log
 * alone, so it holds when the factory's files no longer declare those steps.
 */
export function unrunSteps(
  events: readonly OfsEvent[],
): { end: EndRecord; steps: string[] } | undefined {
  const end = lastEnd(events);
  if (end === undefined) return undefined;
  let owed: string[] = [];
  for (const event of events) {
    if (event.type === "finally.owed" && event.payload.endSeq === end.seq)
      owed = event.payload.steps;
    else if (
      event.type === "finally.not_run" &&
      event.payload.endSeq === end.seq
    )
      return undefined;
  }
  const steps = stepStates(
    events,
    end.seq,
    owed.map((name) => ({ name })),
  )
    .filter((state) => !state.ended && !state.dangling)
    .map((state) => state.name);
  return steps.length === 0 ? undefined : { end, steps };
}

/**
 * Whether a process has something to do for the task's end: steps of `steps` to run, or steps of
 * the end to record as not run. Which of the two it is, the run decides (`Executor.run`).
 */
export function endOwes(
  events: readonly OfsEvent[],
  steps: readonly FinallyStep[],
): boolean {
  return pendingFinally(events, steps) || unrunSteps(events) !== undefined;
}
