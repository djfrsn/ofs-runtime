/**
 * The parts of a command stage (`x-ofs.run`) that do not need the executor: where its outputs
 * file lives, the variables it is given, how its exit code is read, what its outputs file may
 * hold, and the crash rule. See docs/execution.md.
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import type { PULL_REQUEST_OUTPUT, REASON_OUTPUT } from "../deliver/outputs.js";
import { AGENT_SESSION_MARKER } from "../harness/env.js";
import type { Json, JsonObject } from "../model/types.js";
import { EXIT_CODE_DEFAULT, type ExitResult, type RunSpec } from "./config.js";
import type { OfsEvent } from "./events.js";
import { slugify, type FactoryPaths } from "./home.js";
import { SCRATCH_ENV, scratchEnv } from "./scratch.js";
import { TASK_BASE_ENV } from "./task-base.js";

/**
 * Two outputs of a delivery, held to its own words by type: `ofs validate` reads this file and
 * loads no module of a delivery.
 */
const PULL_REQUEST: typeof PULL_REQUEST_OUTPUT = "pullRequest";
const NOTHING_REASON: typeof REASON_OUTPUT = "nothingDelivered";

/** A larger outputs file is refused rather than parsed: outputs are a result, not a payload. */
const MAX_OUTPUTS_BYTES = 1024 * 1024;

/** A JSON object, decoded at the boundary (a list and a scalar are not one). */
const JsonObjectSchema = z.record(z.string(), z.json());

/** Outputs of the stages of one task, as the store keeps them. */
export type StageOutputs = Record<string, { visit: number; outputs: Json }>;

/** What the runtime knows about the task when it builds the command's environment. */
export interface CommandContext {
  taskId: string;
  stage: string;
  /** The task's branch, or the empty string when the task has no git worktree. */
  branch: string;
  /** The branch the task's log says it lands on, or the empty string when it names none. */
  target: string;
  /** Absolute path of the outputs file. */
  outputsFile: string;
  /** When this visit of the stage started (`visitStartedAt`); undefined: the log does not say. */
  visitStartedAt: string | undefined;
  /** Latest outputs of each stage of this task. */
  outputs: StageOutputs;
  /** The task's scratch folder, as `openScratch` returns it. */
  scratch: string | undefined;
}

/** The outputs file of one visit of a command stage. */
export interface OutputsFile {
  /** Absolute path, as the command is given it. */
  path: string;
  /** The same file relative to the factory folder: what the log holds. */
  relative: string;
}

/**
 * Creates (or empties) the outputs file of this visit and returns where it is: under the
 * factory, never inside a worktree, so a command that writes its outputs does not put them into
 * the task's change.
 */
export function makeOutputsFile(
  paths: FactoryPaths,
  taskId: string,
  stage: string,
  visit: number,
): OutputsFile {
  const dir = join(paths.dir, "commands", slugify(taskId));
  mkdirSync(dir, { recursive: true });
  const name = `${slugify(stage)}-${visit}.json`;
  const path = join(dir, name);
  writeFileSync(path, "");
  return { path, relative: `commands/${slugify(taskId)}/${name}` };
}

/** What one `x-ofs.run.env` value says: a literal, one reference, or neither. */
export type EnvValue =
  | { kind: "literal"; value: string }
  | { kind: "task.id" }
  | { kind: "task.branch" }
  | { kind: "task.target" }
  | { kind: "outputs"; stage: string; key: string }
  | { kind: "invalid" };

const REFERENCE = /^\{\{([^{}]+)\}\}$/;

/**
 * Reads one `x-ofs.run.env` value: a literal string, exactly one reference, or invalid. A value
 * that holds `{{` anywhere else is invalid — nothing of a task is spliced into text. A reference
 * is written exactly as the four forms are, with no spaces inside the braces, so there is one
 * spelling of each and no guessing at what a near miss meant.
 * `{{outputs.<stage>.<key>}}` splits at the last dot, so a stage name may hold a dot and a
 * key may not.
 */
export function envValue(value: string): EnvValue {
  const match = REFERENCE.exec(value);
  if (!match)
    return value.includes("{{")
      ? { kind: "invalid" }
      : { kind: "literal", value };
  const reference = match[1] ?? "";
  if (reference === "task.id") return { kind: "task.id" };
  if (reference === "task.branch") return { kind: "task.branch" };
  if (reference === "task.target") return { kind: "task.target" };
  if (!reference.startsWith("outputs.")) return { kind: "invalid" };
  const rest = reference.slice("outputs.".length);
  const dot = rest.lastIndexOf(".");
  if (dot <= 0 || dot === rest.length - 1) return { kind: "invalid" };
  return {
    kind: "outputs",
    stage: rest.slice(0, dot),
    key: rest.slice(dot + 1),
  };
}

/** The environment the command gets, or the reference that could not be resolved. */
export type EnvResult = { env: Record<string, string> } | { failed: string };

/** A value that is not a string is given as its JSON text. */
function asText(value: Json): string {
  const text = z.string().safeParse(value);
  return text.success ? text.data : JSON.stringify(value);
}

/** One resolved value, or the reason the stage fails. */
function resolveValue(
  name: string,
  value: EnvValue,
  context: CommandContext,
): { text: string } | { failed: string } {
  if (value.kind === "literal") return { text: value.value };
  if (value.kind === "task.id") return { text: context.taskId };
  if (value.kind === "task.branch") return { text: context.branch };
  if (value.kind === "task.target") return { text: context.target };
  if (value.kind === "invalid") {
    return {
      failed: `x-ofs.run.env.${name} is neither a literal string nor one of {{task.id}}, {{task.branch}}, {{task.target}} and {{outputs.<stage>.<key>}}`,
    };
  }
  const outputs = JsonObjectSchema.safeParse(
    context.outputs[value.stage]?.outputs,
  );
  const held = outputs.success ? outputs.data[value.key] : undefined;
  if (held === undefined) {
    return {
      failed: `x-ofs.run.env.${name} reads {{outputs.${value.stage}.${value.key}}}, and ${whyMissing(value, outputs.data)}`,
    };
  }
  return { text: asText(held) };
}

/** Why a stage has no such output: for the pull request of a delivery, that there was nothing to deliver. */
function whyMissing(
  { stage, key }: { stage: string; key: string },
  outputs: Record<string, Json> | undefined,
): string {
  const nothing = key === PULL_REQUEST ? outputs?.[NOTHING_REASON] : undefined;
  return nothing === undefined
    ? `stage ${stage} has no output ${key} in this task`
    : asText(nothing);
}

/** When this visit of the stage started, an ISO time: the same for every run of one visit. */
const VISIT_STARTED_ENV = "OFS_VISIT_STARTED_AT";

/** The stage's `x-ofs.run.timeoutSeconds`: how long the command may run before it is killed. */
const STAGE_TIMEOUT_ENV = "OFS_STAGE_TIMEOUT_SECONDS";

/**
 * Variable names `x-ofs.run.env` may not set: the seven the runtime owns for every command stage,
 * `OFS_TASK_BASE`, which it sets after the cleaned environment is built (`task-base.ts`), the
 * agent-session marker, which is what stops a command the runtime started inside an agent session
 * from answering its own gate (decision 222), `OFS_UNITS`, the units of the work pool the
 * command holds (1196), and `OFS_HOME`, the runtime's own home (`command-env.ts`).
 * `ofs validate` refuses them by name.
 */
export const RESERVED_ENV_NAMES: readonly string[] = [
  "OFS_TASK_ID",
  "OFS_STAGE",
  "OFS_TASK_BRANCH",
  "OFS_OUTPUTS_FILE",
  VISIT_STARTED_ENV,
  STAGE_TIMEOUT_ENV,
  SCRATCH_ENV,
  TASK_BASE_ENV,
  AGENT_SESSION_MARKER,
  // `UNITS_ENV` of `work.ts`, written out so that reading a factory loads nothing of the pool.
  "OFS_UNITS",
  "OFS_HOME",
];

/**
 * The variables of one run: the stage's own `env`, then what the runtime sets, which wins. A
 * reference to a key that is missing when the stage runs fails the stage, naming it.
 *
 * The order is the control: `ofs validate` refuses an `env` entry that names one of
 * `RESERVED_ENV_NAMES`, and a factory that reaches the executor without that check (a graph built
 * in code) still cannot move `OFS_OUTPUTS_FILE` or clear the session marker.
 */
export function commandEnv(spec: RunSpec, context: CommandContext): EnvResult {
  // The temporary folder is the task's unless the stage names one; `OFS_SCRATCH` always is.
  const { scratch } = context;
  const own = scratch === undefined ? {} : scratchEnv(scratch);
  const env = new Map<string, string>(Object.entries(own));
  for (const [name, value] of Object.entries(spec.env)) {
    const resolved = resolveValue(name, envValue(value), context);
    if ("failed" in resolved) return { failed: resolved.failed };
    env.set(name, resolved.text);
  }
  env.delete(SCRATCH_ENV);
  if (scratch !== undefined) env.set(SCRATCH_ENV, scratch);
  env.set("OFS_TASK_ID", context.taskId);
  env.set("OFS_STAGE", context.stage);
  env.set("OFS_TASK_BRANCH", context.branch);
  env.set("OFS_OUTPUTS_FILE", context.outputsFile);
  env.set(STAGE_TIMEOUT_ENV, String(spec.timeoutSeconds));
  env.delete(VISIT_STARTED_ENV);
  if (context.visitStartedAt !== undefined)
    env.set(VISIT_STARTED_ENV, context.visitStartedAt);
  // `OFS_TASK_BASE` is not set here: the runtime sets it, or takes it away, after the cleaned
  // environment is built, so no name of this map can reach a command under it (`withTaskBase`).
  env.delete(TASK_BASE_ENV);
  env.delete(AGENT_SESSION_MARKER);
  return { env: Object.fromEntries(env) };
}

/** Where a command stage's command runs: the task's workspace, or the folder its `cwd` names. */
export function commandCwd(workspace: string, spec: RunSpec): string {
  return spec.cwd === undefined ? workspace : resolve(workspace, spec.cwd);
}

/**
 * What an exit code means for this stage: its own entry, else the map's `default` entry, else
 * `fail`. A command that never ran (a timeout, a shell that could not be started) has no code
 * and always fails, `default` or not: there is no result to read.
 */
export function exitResult(spec: RunSpec, exitCode: number | null): ExitResult {
  if (exitCode === null) return "fail";
  return (
    spec.exitCodes[String(exitCode)] ??
    spec.exitCodes[EXIT_CODE_DEFAULT] ??
    "fail"
  );
}

/** Whether the stage maps this code at all: by its own entry or by the map's `default` entry. */
export function exitCodeListed(spec: RunSpec, exitCode: number): boolean {
  return (
    spec.exitCodes[String(exitCode)] !== undefined ||
    spec.exitCodes[EXIT_CODE_DEFAULT] !== undefined
  );
}

/** How the stage maps `exitCode`, in the words the log and a failure reason use. */
export function exitCodeMapping(spec: RunSpec, exitCode: number): string {
  if (spec.exitCodes[String(exitCode)] !== undefined)
    return `which the stage maps to ${spec.exitCodes[String(exitCode)]}`;
  const fallback = spec.exitCodes[EXIT_CODE_DEFAULT];
  const listed = Object.keys(spec.exitCodes).join(", ");
  return fallback === undefined
    ? `which the stage does not list (listed: ${listed})`
    : `which the stage's ${EXIT_CODE_DEFAULT} entry maps to ${fallback}`;
}

/** The outputs the command wrote, or why the file is not outputs. */
export type OutputsResult = { outputs: JsonObject } | { failed: string };

/**
 * What the outputs file is now: gone, a regular file of `size` bytes, something that is not a
 * file, or something the runtime cannot look at (a folder above it that it may not enter).
 */
type OutputsFileState =
  | { kind: "missing" }
  | { kind: "file"; size: number }
  | { kind: "other" }
  | { kind: "unknown" };

/**
 * Reads the outputs file after a successful exit: one JSON object. An empty or missing file is
 * `{}`; anything else fails the stage. A command that replaced the file with a folder, or left
 * one that cannot be read, fails it too rather than throwing out of the step.
 */
export function readOutputsFile(path: string): OutputsResult {
  const state = fileState(path);
  if (state.kind === "missing") return { outputs: {} };
  if (state.kind === "other") {
    return {
      failed: "the outputs file is not a regular file any more",
    };
  }
  if (state.kind === "unknown")
    return { failed: "the outputs file cannot be looked at" };
  if (state.size === 0) return { outputs: {} };
  if (state.size > MAX_OUTPUTS_BYTES) {
    return {
      failed: `the outputs file holds ${state.size} bytes, over the limit of ${MAX_OUTPUTS_BYTES}`,
    };
  }
  const text = read(path);
  if (text === undefined) return { failed: "the outputs file cannot be read" };
  if (text.trim() === "") return { outputs: {} };
  const value = parseJson(text);
  if (value === undefined) return { failed: "the outputs file is not JSON" };
  const object = JsonObjectSchema.safeParse(value);
  if (!object.success)
    return { failed: "the outputs file is JSON but not an object" };
  return { outputs: object.data };
}

/**
 * The last line a failed command printed, for the task's failure reason: `, saying "..."`, one
 * line of at most 300 characters, or nothing when it printed none. A command that fails with a
 * sentence (what is wrong, what to do) is then read where the task is read, not only in a blob.
 */
export function lastWords(output: string): string {
  const line = output
    .split("\n")
    .map((l) => l.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim())
    .findLast((l) => l !== "");
  if (line === undefined) return "";
  return `, saying ${JSON.stringify(line.length > 300 ? `${line.slice(0, 299)}…` : line)}`;
}

const Waiting = z.looseObject({ waiting: z.string() });

/** The longest note of a waiting command, in characters. */
const WAITING_NOTE_MAX = 200;

/**
 * What a run that asked to be run again says it waits for: the `waiting` text of its outputs
 * file, as one line (docs/execution.md, 830). The file is emptied before the next run, so
 * this is the only thing ever read from it after such a run. Anything else there, and a file
 * that is not one JSON object, gives no note: a wait never fails for what it says.
 */
export function waitingNote(path: string): string | undefined {
  const file = readOutputsFile(path);
  const said = Waiting.safeParse("outputs" in file ? file.outputs : undefined);
  if (!said.success) return undefined;
  const line = said.data.waiting.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  if (line === "") return undefined;
  return line.length > WAITING_NOTE_MAX
    ? `${line.slice(0, WAITING_NOTE_MAX - 1)}…`
    : line;
}

function fileState(path: string): OutputsFileState {
  try {
    const stat = statSync(path);
    return stat.isFile()
      ? { kind: "file", size: stat.size }
      : { kind: "other" };
  } catch (error) {
    // Only a file that is not there is "missing", and so `{}`. Any other failure (no right to
    // look, a broken link above it) is not known to be empty, and fails the stage.
    return isNodeError(error) && error.code === "ENOENT"
      ? { kind: "missing" }
      : { kind: "unknown" };
  }
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

/** The file's text, or undefined when it cannot be read (permissions, a race, a device). */
function read(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

/** The file's JSON, or undefined when it does not parse. */
function parseJson(text: string): Json | undefined {
  try {
    const parsed = z.json().safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * When this visit of the stage started: the time of its `visit.counted` event. Every run of a
 * command that is run again later reads the same time, also after a restart and `ofs retry`.
 */
export function visitStartedAt(
  events: readonly OfsEvent[],
  stage: string,
  visit: number,
): string | undefined {
  return events.findLast(
    (event) =>
      event.type === "visit.counted" &&
      event.stage === stage &&
      event.payload.visit === visit,
  )?.time;
}

/**
 * Whether the log holds a `command.started` of this stage visit with no `command.ended` after
 * it: a crash while the command ran. The runtime does not run such a command again by itself —
 * it may have had effects — and `ofs retry` clears the dangling start.
 */
export function startedWithoutEnd(
  events: readonly OfsEvent[],
  stage: string,
  visit: number,
): boolean {
  let dangling = false;
  for (const event of events) {
    if (event.type === "task.retried" || event.type === "task.reopened")
      dangling = false;
    else if (event.stage !== stage) continue;
    else if (event.type === "command.started" && event.payload.visit === visit)
      dangling = true;
    else if (event.type === "command.ended" && event.payload.visit === visit)
      dangling = false;
  }
  return dangling;
}

/** What stopped the command that began last and did not end: the task itself (`ofs stop <task>`), or the runtime. */
export function whatStopped(
  events: readonly OfsEvent[],
): "the task was stopped" | "the runtime stopped" {
  const last = events.findLast(
    ({ type }) => type === "command.started" || type === "work.stopped",
  );
  return last?.type === "work.stopped" && last.payload.reason === "stopped"
    ? "the task was stopped"
    : "the runtime stopped";
}
