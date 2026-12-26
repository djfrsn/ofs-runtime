import { z } from "zod";
import { personsGate, writesNothing } from "../load/xofs-read-only.js";
import {
  DEFAULT_TURN_SETTINGS,
  MIN_TURN_SECONDS,
  type EffectiveFactory,
  type Gate,
  type Json,
  type JsonObject,
  type Stage,
  type TurnSettings,
} from "../model/types.js";
import {
  DELIVER_OUTPUT_SCHEMA,
  deliverSettings,
  type DeliverSpec,
} from "../deliver/settings.js";
import { taskTagSetting } from "../deliver/tracker.js";
import { reviewResultSchema } from "../review/judge.js";
import {
  postReviewSettings,
  type PostReviewSpec,
} from "../review/post-settings.js";
import { stageReview, type RuledReviewSettings } from "../review/rules.js";

/**
 * Typed, defensive readers for this runtime's `x-ofs` extension fields. The loader validates
 * their shape against the extension schema; the executor still refuses to guess on bad input.
 */

export const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_MAX_VISITS = 5;
export const DEFAULT_CHECK_TIMEOUT_SECONDS = 600;

export class ConfigError extends Error {}

export interface CheckSpec {
  name: string;
  run: string;
  timeoutSeconds: number;
  /** Its standard output is findings (`findings.ts`); absent for any other check. */
  findings?: true;
}

export interface StageSettings {
  checks: CheckSpec[];
  /** How many times one visit may be asked again after a rejected result or a failed check. */
  maxAttempts: number;
  maxVisits: number;
  /** Limits of each turn of the stage (`x-ofs.turn`, else the factory default). */
  turn: TurnSettings;
  outputSchema?: JsonObject;
  session: "worker" | "fresh";
  /** `x-ofs.review`: a review stage (docs/review.md). Its session is always fresh and its outputs follow the review result schema. */
  review?: RuledReviewSettings;
  /** `x-ofs.postReview`: the runtime posts this stage's review on the pull request (docs/review.md). */
  postReview?: PostReviewSpec;
  /** `x-ofs.deliver`: the runtime pushes and opens the pull request when the stage's work is committed (docs/delivery.md). */
  deliver?: DeliverSpec;
  /** `x-ofs.readOnly`: the stage's turn may not change files (docs/execution.md). */
  readOnly?: true;
  /** `x-ofs.decisions`: the stage's outputs carry the list `decisions`; the executor adds it to `outputSchema` (`decisions.ts`). */
  decisions?: true;
}

export interface GateSettings {
  answers?: string[];
  openIf?: { run: string; timeoutSeconds: number };
  /** `x-ofs.answeredBy: person`: no delegate may answer this gate (docs/execution.md). */
  personOnly?: boolean;
}

export interface Defaults {
  maxAttempts: number;
  maxVisits: number;
  /** Limits of every turn the factory's stages and workers run (`x-ofs.defaults.turn`). */
  turn: TurnSettings;
  /** `auto`: the runtime commits a leaf stage's uncommitted work when the stage ends. `off`: it never commits. */
  commit: "auto" | "off";
  /** `x-ofs.taskTag`: the tag of the line that names a task, when the factory names one. */
  taskTag: string | undefined;
}

/** A YAML mapping: not a list, a scalar or null. */
const Mapping = z.record(z.string(), z.unknown());
/** A shell command: text that is not blank. */
const Command = z.string().refine((run) => run.trim() !== "");
/** A check or openIf entry: a mapping with a command; its other keys are read one by one. */
const CommandEntry = z.looseObject({ run: Command });
const CheckName = z.string().min(1);
const Answers = z.array(z.string().min(1)).min(1);
const Session = z.enum(["worker", "fresh"]);

/**
 * The value as a mapping, or undefined when it is not one. Only this level is checked, and the
 * mapping is returned as it was given (its values are `Json` already, as every `ext` is).
 */
function mapping(value: Json | undefined): JsonObject | undefined {
  return isMapping(value) ? value : undefined;
}

function isMapping(value: Json | undefined): value is JsonObject {
  return Mapping.safeParse(value).success;
}

export function xofs(ext: JsonObject, where: string): JsonObject {
  const x = mapping(ext["x-ofs"] ?? {});
  if (!x) throw new ConfigError(`${where}: x-ofs must be a mapping`);
  return x;
}

function positiveInt(
  value: unknown,
  where: string,
  fallback: number,
  min = 1,
): number {
  if (value === undefined || value === null) return fallback;
  const parsed = z.number().min(min).refine(Number.isInteger).safeParse(value);
  if (!parsed.success) {
    throw new ConfigError(`${where} must be an integer >= ${min}`);
  }
  return parsed.data;
}

/**
 * One limit of `x-ofs.turn` as it is written: whole seconds, never under a minute
 * (docs/validation.md). A key that is there holds a number; only leaving it out inherits.
 */
function limitSeconds(value: Json, where: string): number {
  if (!Number.isInteger(value) || Number(value) < MIN_TURN_SECONDS) {
    throw new ConfigError(
      `${where} must be a whole number of seconds, at least ${MIN_TURN_SECONDS}`,
    );
  }
  return Number(value);
}

/**
 * `x-ofs.turn` of a stage or of the factory defaults. Each key falls back on its own, so a stage
 * that sets only `maxSeconds` keeps the factory's stall limit. `ofs validate` rejects a bad value
 * with its own diagnostic; this reader still refuses to guess if one reaches it.
 */
function turnSettings(
  value: Json | undefined,
  where: string,
  fallback: TurnSettings,
): TurnSettings {
  if (value === undefined || value === null) return fallback;
  if (!isMapping(value)) throw new ConfigError(`${where} must be a mapping`);
  const stall = value["stallSeconds"];
  const stallSeconds =
    stall === undefined
      ? fallback.stallSeconds
      : limitSeconds(stall, `${where}.stallSeconds`);
  const max = value["maxSeconds"];
  const maxSeconds =
    max === undefined
      ? fallback.maxSeconds
      : limitSeconds(max, `${where}.maxSeconds`);
  if (maxSeconds !== undefined && maxSeconds < stallSeconds) {
    throw new ConfigError(
      `${where}.maxSeconds (${maxSeconds}) must not be below the stall limit in effect (${stallSeconds} s)`,
    );
  }
  return maxSeconds === undefined
    ? { stallSeconds }
    : { stallSeconds, maxSeconds };
}

export function factoryDefaults(factory: EffectiveFactory): Defaults {
  const x = xofs(factory.ext, "factory");
  const defaults = mapping(x["defaults"] ?? {});
  if (!defaults)
    throw new ConfigError("factory: x-ofs.defaults must be a mapping");
  return {
    maxAttempts: positiveInt(
      defaults["maxAttempts"],
      "factory: x-ofs.defaults.maxAttempts",
      DEFAULT_MAX_ATTEMPTS,
      0,
    ),
    maxVisits: positiveInt(
      defaults["maxVisits"],
      "factory: x-ofs.defaults.maxVisits",
      DEFAULT_MAX_VISITS,
    ),
    turn: turnSettings(
      defaults["turn"],
      "factory: x-ofs.defaults.turn",
      DEFAULT_TURN_SETTINGS,
    ),
    commit: commitMode(defaults["commit"]),
    taskTag: setting(() => taskTagSetting(x["taskTag"])),
  };
}

function commitMode(v: Json | undefined): "auto" | "off" {
  if (v === undefined || v === null || v === "auto") return "auto";
  if (v === "off") return "off";
  throw new ConfigError("factory: x-ofs.defaults.commit must be auto or off");
}

/** An entry with a command, and the command with its time limit; `at` names the setting. */
function timedCommand(value: unknown, at: string) {
  const entry = CommandEntry.safeParse(value);
  if (!entry.success) throw new ConfigError(`${at} needs a run command`);
  const { data } = entry;
  const timeoutSeconds = positiveInt(
    data["timeoutSeconds"],
    `${at}.timeoutSeconds`,
    DEFAULT_CHECK_TIMEOUT_SECONDS,
  );
  return { data, command: { run: data.run, timeoutSeconds } };
}

function checkSpecs(value: Json | undefined, where: string): CheckSpec[] {
  const list = z.array(z.unknown()).safeParse(value ?? []);
  if (!list.success)
    throw new ConfigError(`${where}: x-ofs.checks must be a list`);
  return list.data.map((c, i) => {
    const { data, command } = timedCommand(c, `${where}: x-ofs.checks[${i}]`);
    const name = CheckName.safeParse(data["name"]);
    const spec: CheckSpec = {
      name: name.success ? name.data : `check-${i + 1}`,
      ...command,
    };
    if (data["findings"] === true) spec.findings = true;
    return spec;
  });
}

/** A setting read by another module, whose error becomes this layer's `ConfigError`. */
function setting<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw new ConfigError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

export function stageSettings(stage: Stage, defaults: Defaults): StageSettings {
  const where = `stage ${stage.name}`;
  const x = xofs(stage.ext, where);
  const checks = checkSpecs(x["checks"], where);
  const session = Session.safeParse(x["session"] ?? "worker");
  if (!session.success)
    throw new ConfigError(`${where}: x-ofs.session must be worker or fresh`);
  const schema = x["outputSchema"];
  const outputSchema = mapping(schema);
  if (schema !== undefined && schema !== null && !outputSchema) {
    throw new ConfigError(
      `${where}: x-ofs.outputSchema must be a JSON Schema object`,
    );
  }
  const settings: StageSettings = {
    checks,
    maxAttempts: positiveInt(
      x["maxAttempts"],
      `${where}: x-ofs.maxAttempts`,
      defaults.maxAttempts,
      0,
    ),
    maxVisits: positiveInt(
      x["maxVisits"],
      `${where}: x-ofs.maxVisits`,
      defaults.maxVisits,
    ),
    turn: turnSettings(x["turn"], `${where}: x-ofs.turn`, defaults.turn),
    session: session.data,
  };
  if (outputSchema) settings.outputSchema = outputSchema;
  const review = setting(() => stageReview(stage, x["review"], where));
  if (review) {
    settings.review = review;
    settings.session = "fresh";
    settings.outputSchema = reviewResultSchema(review.rules);
    // The posting is a step of a review stage, so it is read only for one (`ofs validate` refuses
    // it elsewhere); without it nothing is posted and no `gh` runs (docs/review.md).
    const post = setting(() => postReviewSettings(x["postReview"], where));
    if (post) settings.postReview = post;
  }
  // A delivering stage's outputs are the runtime's too: the parts of the pull request's
  // description an agent supplies. `ofs validate` refuses `x-ofs.outputSchema` beside it.
  const deliver = setting(() => deliverSettings(x["deliver"], where));
  if (deliver) {
    if (defaults.taskTag !== undefined) deliver.taskTag = defaults.taskTag;
    settings.deliver = deliver;
    settings.outputSchema = DELIVER_OUTPUT_SCHEMA;
  }
  // One that proposes (`proposal.ts`, `improvement.ts`) or checks (`qa-stage.ts`) writes no file.
  const readOnly = writesNothing(stage) ? true : x["readOnly"];
  if (readOnlyStage(readOnly, where, settings)) settings.readOnly = true;
  if (x["decisions"] === true) settings.decisions = true;
  return settings;
}

/**
 * `x-ofs.readOnly`: a stage whose turn may not change files. The permission rules of the turn's
 * kind refuse its edits and the guard by result undoes a change it made anyway
 * (docs/execution.md). A review stage's and a delivering stage's turns are held to that by their
 * own settings and keep their own reasons, so the setting beside one of them changes nothing.
 */
function readOnlyStage(
  value: unknown,
  where: string,
  settings: StageSettings,
): boolean {
  const readOnly = z.boolean().safeParse(value ?? false);
  if (!readOnly.success)
    throw new ConfigError(`${where}: x-ofs.readOnly must be true or false`);
  return (
    readOnly.data &&
    settings.review === undefined &&
    settings.deliver === undefined
  );
}

export function gateSettings(stage: Stage, gate: Gate): GateSettings {
  const where = `stage ${stage.name} gate ${gate.name}`;
  const x = xofs(gate.ext, where);
  const settings: GateSettings = {};
  if (x["answers"] !== undefined && x["answers"] !== null) {
    const answers = Answers.safeParse(x["answers"]);
    if (!answers.success) {
      throw new ConfigError(
        `${where}: x-ofs.answers must be a non-empty list of strings`,
      );
    }
    settings.answers = answers.data;
  }
  const openIf = x["openIf"];
  if (openIf !== undefined && openIf !== null && openIf !== "requested")
    settings.openIf = timedCommand(openIf, `${where}: x-ofs.openIf`).command;
  // `person` is the only value the schema accepts; anything else is refused at `ofs validate`.
  if (personsGate(stage, gate)) settings.personOnly = true;
  return settings;
}

/** The shells a command stage may name (`x-ofs.run.shell`). There is no default. */
export const RUN_SHELLS = ["sh", "bash", "pwsh", "powershell", "cmd"] as const;
export type RunShell = (typeof RUN_SHELLS)[number];

/**
 * What one exit code of a command stage means. `retry` asks for the command to be run again
 * later, which is how a wait is written (docs/execution.md). A code the map does not hold, and
 * that no `default` entry covers, fails the task.
 */
export type ExitResult = "success" | "fail" | "retry";

/** The key of `x-ofs.run.exitCodes` that covers every code the map does not list by number. */
export const EXIT_CODE_DEFAULT = "default";

/** Shortest interval between two runs of one command stage, in seconds. */
export const MIN_RETRY_INTERVAL_SECONDS = 1;

/** `x-ofs.run.retry`: how a code mapped to `retry` is run again, and what ends the waiting. */
export interface RetrySpec {
  /** Seconds between the end of one run and the start of the next; at least 1. */
  intervalSeconds: number;
  /** How many times the command may run in one visit of the stage. */
  maxRuns?: number;
  /** Counted from the first start of the command in this visit of the stage. */
  timeoutSeconds?: number;
  /** How long what the command says it waits for may stay the same (984). */
  unchangedSeconds?: number;
  /**
   * The interval grows: after run `n` of a visit the wait is `intervalSeconds * factor^(n-1)`
   * seconds, at most `maxSeconds` (`x-ofs.run.retry.backoff`, 836). Absent: every wait is
   * `intervalSeconds`.
   */
  backoff?: { factor: number; maxSeconds: number };
}

const Backoff = z.strictObject({
  factor: z.number().gt(1).max(10),
  maxSeconds: z.number().int().positive(),
});

/** `x-ofs.run`: the command a leaf stage runs instead of an agent turn (docs/execution.md). */
export interface RunSpec {
  shell: RunShell;
  command: string;
  /** As written: a path relative to the folder a check would run in, or an absolute one. */
  cwd?: string;
  timeoutSeconds: number;
  /**
   * Exit code (as text) or `default` to its result; `{ "0": "success" }` when the stage lists
   * none.
   */
  exitCodes: Record<string, ExitResult>;
  /** Variable name to a literal string or exactly one reference (docs/execution.md). */
  env: Record<string, string>;
  /** Set when the map holds `retry`; `ofs validate` refuses one without the other. */
  retry?: RetrySpec;
  /**
   * The factory says a run of this command the runtime did not see end may be run again
   * (`x-ofs.run.rerun`, 831): its command decides each run from what is there, so a second
   * run does nothing twice. Absent, the crash rule holds and such a task fails (decision 244).
   */
  rerun?: true;
  /** Its standard output is findings (`findings.ts`); absent for any other command. */
  findings?: true;
}

const RunEntry = z.looseObject({ shell: z.enum(RUN_SHELLS), command: Command });
const ExitCodes = z.record(
  z.string().regex(/^(-?\d+|default)$/),
  z.enum(["success", "fail", "retry"]),
);
const RunEnv = z.record(z.string().regex(/^[A-Za-z_]\w*$/), z.string());

/** `x-ofs.run` of a stage, or undefined when the stage runs an agent turn. */
export function runSettings(stage: Stage): RunSpec | undefined {
  const where = `stage ${stage.name}`;
  const value = xofs(stage.ext, where)["run"];
  if (value === undefined || value === null) return undefined;
  const entry = RunEntry.safeParse(value);
  if (!entry.success) {
    throw new ConfigError(
      `${where}: x-ofs.run needs a shell (${RUN_SHELLS.join(", ")}) and a command`,
    );
  }
  const exitCodes = ExitCodes.safeParse(
    entry.data["exitCodes"] ?? { 0: "success" },
  );
  if (!exitCodes.success) {
    throw new ConfigError(
      `${where}: x-ofs.run.exitCodes maps an exit code, or ${EXIT_CODE_DEFAULT}, to success, fail or retry`,
    );
  }
  const env = RunEnv.safeParse(entry.data["env"] ?? {});
  if (!env.success)
    throw new ConfigError(`${where}: x-ofs.run.env maps names to strings`);
  const spec: RunSpec = {
    shell: entry.data.shell,
    command: entry.data.command,
    timeoutSeconds: positiveInt(
      entry.data["timeoutSeconds"],
      `${where}: x-ofs.run.timeoutSeconds`,
      DEFAULT_CHECK_TIMEOUT_SECONDS,
    ),
    exitCodes: exitCodes.data,
    env: env.data,
  };
  const cwd = z.string().min(1).safeParse(entry.data["cwd"]);
  if (cwd.success) spec.cwd = cwd.data;
  const retry = retrySettings(entry.data["retry"], where);
  if (retry) spec.retry = retry;
  if (entry.data["rerun"] === true) spec.rerun = true;
  if (entry.data["findings"] === true) spec.findings = true;
  return spec;
}

/**
 * `x-ofs.run.retry` of a stage, or undefined when it declares none. `ofs validate` refuses a
 * `retry` in the map without these settings and these settings without a `retry` in the map;
 * this reader only refuses to guess at a value that reaches it.
 */
function retrySettings(value: unknown, where: string): RetrySpec | undefined {
  if (value === undefined || value === null) return undefined;
  const given = Mapping.safeParse(value);
  if (!given.success)
    throw new ConfigError(`${where}: x-ofs.run.retry must be a mapping`);
  const r = given.data;
  const at = `${where}: x-ofs.run.retry`;
  if (r["intervalSeconds"] === undefined)
    throw new ConfigError(`${at} needs an intervalSeconds`);
  const spec: RetrySpec = {
    intervalSeconds: positiveInt(
      r["intervalSeconds"],
      `${at}.intervalSeconds`,
      MIN_RETRY_INTERVAL_SECONDS,
      MIN_RETRY_INTERVAL_SECONDS,
    ),
  };
  const limits = ["maxRuns", "timeoutSeconds", "unchangedSeconds"] as const;
  for (const limit of limits) {
    if (r[limit] !== undefined && r[limit] !== null)
      spec[limit] = positiveInt(r[limit], `${at}.${limit}`, 1);
  }
  if (r["backoff"] !== undefined && r["backoff"] !== null) {
    const backoff = Backoff.safeParse(r["backoff"]);
    if (!backoff.success || backoff.data.maxSeconds < spec.intervalSeconds)
      throw new ConfigError(
        `${at}.backoff needs a factor above 1 and at most 10, and a maxSeconds that is a whole number of seconds not under intervalSeconds`,
      );
    spec.backoff = backoff.data;
  }
  return spec;
}

/** A gate is unconditional when `when` is absent or empty (an empty override clears it). */
export function gateCondition(gate: Gate): string | undefined {
  return gate.when !== undefined && gate.when.trim() !== ""
    ? gate.when
    : undefined;
}
