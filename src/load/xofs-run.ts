/**
 * Checks of `x-ofs.run`, the command a leaf stage runs instead of an agent turn: what it cannot
 * be combined with, and that nothing of the task is spliced into the command's text
 * (docs/execution.md, docs/validation.md).
 */
import { envValue, RESERVED_ENV_NAMES } from "../exec/command-stage.js";
import { MIN_RETRY_INTERVAL_SECONDS } from "../exec/config.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  JsonObject,
  Scope,
} from "../model/types.js";
import { diag, type Code } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";

const KEY = "x-ofs";

/** A setting of `x-ofs` that a command stage cannot carry, with the code that refuses it. */
const REFUSED: ReadonlyArray<readonly [string, Code, string]> = [
  [
    "checks",
    "x-ofs/run-with-checks",
    "a command stage is its own check: the command's exit code decides, and a failure fails the task",
  ],
  [
    "review",
    "x-ofs/run-with-review",
    "a review stage is an agent turn, and a command stage runs none",
  ],
  [
    "evidence",
    "x-ofs/run-with-evidence",
    "evidence is collected after a stage an agent worked",
  ],
  [
    "turn",
    "x-ofs/run-with-turn",
    "a command stage runs no turn; its limit is x-ofs.run.timeoutSeconds",
  ],
];

/** `x-ofs.run` of a raw stage object, or undefined when it declares none. */
function runOf(stage: JsonObject): JsonObject | undefined {
  const x = stage[KEY];
  if (!isObject(x)) return undefined;
  const run = x["run"];
  return isObject(run) ? run : undefined;
}

/** `{{` in a command or a folder: the author meant a value of the task, which `env` carries. */
function placeholder(
  run: JsonObject,
  key: "command" | "cwd",
  file: string,
  at: string,
): Diagnostic[] {
  const value = run[key];
  if (!isString(value) || !value.includes("{{")) return [];
  return [
    diag(
      "x-ofs/run-placeholder-in-command",
      `x-ofs.run.${key} holds \`{{\`: a value of the task never becomes part of the command's text; pass it in x-ofs.run.env, which the command reads as a variable`,
      { file, pointer: pointer(at, key) },
    ),
  ];
}

/**
 * Each `x-ofs.run.env` entry: a name the runtime does not own, and a value that is a literal
 * string or exactly one supported reference.
 */
function envValues(run: JsonObject, file: string, at: string): Diagnostic[] {
  const env = run["env"];
  if (!isObject(env)) return [];
  const out: Diagnostic[] = [];
  for (const [name, value] of Object.entries(env)) {
    const where = { file, pointer: pointer(at, "env", name) };
    if (RESERVED_ENV_NAMES.includes(name)) {
      out.push(
        diag(
          "x-ofs/run-reserved-env-name",
          `x-ofs.run.env.${name} is set by the runtime for every command stage (${RESERVED_ENV_NAMES.join(", ")}); a stage adds variables and cannot replace these`,
          where,
        ),
      );
      continue;
    }
    if (!isString(value) || envValue(value).kind !== "invalid") continue;
    out.push(
      diag(
        "x-ofs/run-invalid-env-reference",
        `x-ofs.run.env.${name} is neither a literal string nor exactly one reference ({{task.id}}, {{task.branch}}, {{task.target}} or {{outputs.<stage>.<key>}}), written with no spaces inside the braces`,
        where,
      ),
    );
  }
  return out;
}

/**
 * `x-ofs.run.retry` and the `retry` entries of `exitCodes`: one needs the other, the interval is
 * a whole number of seconds of at least 1, and at least one limit ends the waiting
 * (docs/execution.md).
 */
function retry(run: JsonObject, file: string, at: string): Diagnostic[] {
  const codes = run["exitCodes"];
  const retries =
    isObject(codes) && Object.values(codes).includes("retry")
      ? codes
      : undefined;
  const settings = run["retry"];
  if (settings === undefined || settings === null) {
    if (retries === undefined) return [];
    return [
      diag(
        "x-ofs/run-retry-code-without-settings",
        "x-ofs.run.exitCodes maps a code to `retry` without x-ofs.run.retry: add an intervalSeconds and at least one of maxRuns, timeoutSeconds and unchangedSeconds",
        { file, pointer: pointer(at, "exitCodes") },
      ),
    ];
  }
  const out: Diagnostic[] = [];
  if (retries === undefined) {
    out.push(
      diag(
        "x-ofs/run-retry-without-code",
        "x-ofs.run.retry without a `retry` in x-ofs.run.exitCodes: nothing would ever be run again. Map a code (or `default`) to `retry`, or drop the settings",
        { file, pointer: pointer(at, "retry") },
      ),
    );
  }
  if (!isObject(settings)) return out;
  const interval = settings["intervalSeconds"];
  if (
    interval !== undefined &&
    (!Number.isInteger(interval) ||
      Number(interval) < MIN_RETRY_INTERVAL_SECONDS)
  ) {
    out.push(
      diag(
        "x-ofs/run-retry-interval-too-short",
        `x-ofs.run.retry.intervalSeconds must be a whole number of seconds, at least ${MIN_RETRY_INTERVAL_SECONDS}`,
        { file, pointer: pointer(at, "retry", "intervalSeconds") },
      ),
    );
  }
  return [...out, ...limits(settings, file, at)];
}

/** What ends the waiting: at least one limit, and an `unchangedSeconds` that is one. */
function limits(settings: JsonObject, file: string, at: string): Diagnostic[] {
  const unchanged = settings["unchangedSeconds"];
  if (
    unchanged !== undefined &&
    (!Number.isInteger(unchanged) || Number(unchanged) < 1)
  )
    return [
      diag(
        "x-ofs/run-retry-unchanged-not-positive",
        "x-ofs.run.retry.unchangedSeconds must be a whole number of seconds, at least 1",
        { file, pointer: pointer(at, "retry", "unchangedSeconds") },
      ),
    ];
  if (
    unchanged !== undefined ||
    settings["maxRuns"] !== undefined ||
    settings["timeoutSeconds"] !== undefined
  )
    return [];
  return [
    diag(
      "x-ofs/run-retry-no-limit",
      "x-ofs.run.retry needs at least one of maxRuns (how many times the command may run in one visit), timeoutSeconds (counted from the first run of the visit) and unchangedSeconds (how long what the command says it waits for may stay the same): without one the waiting would never end",
      { file, pointer: pointer(at, "retry") },
    ),
  ];
}

/**
 * `x-ofs.run` on one raw stage object: it is a leaf stage, carries none of the settings a turn
 * needs, and splices nothing of the task into its command. `stagePointer` points at the stage.
 */
export function checkStageRun(
  stage: JsonObject,
  file: string,
  stagePointer: string,
): Diagnostic[] {
  const run = runOf(stage);
  if (run === undefined) return [];
  const at = pointer(stagePointer, KEY, "run");
  const x = isObject(stage[KEY]) ? stage[KEY] : {};
  const out: Diagnostic[] = [];
  if (isObject(stage["stages"])) {
    out.push(
      diag(
        "x-ofs/run-on-scope-stage",
        "x-ofs.run on a stage that holds nested stages: only a leaf stage does work of its own; declare the command on a stage inside the scope",
        { file, pointer: at },
      ),
    );
  }
  for (const [key, code, why] of REFUSED) {
    if (x[key] === undefined) continue;
    out.push(
      diag(code, `x-ofs.run cannot be combined with x-ofs.${key}: ${why}`, {
        file,
        pointer: pointer(stagePointer, KEY, key),
      }),
    );
  }
  out.push(...placeholder(run, "command", file, at));
  out.push(...placeholder(run, "cwd", file, at));
  out.push(...envValues(run, file, at));
  out.push(...retry(run, file, at));
  return out;
}

/** Every stage name of the expanded blueprint. */
export function stageNames(scope: Scope, into: Set<string>): Set<string> {
  for (const stage of Object.values(scope.stages)) {
    into.add(stage.name);
    if (stage.kind === "scope") stageNames(stage.scope, into);
  }
  return into;
}

/** `x-ofs.run.env` of one stage, with the pointer of the stage object. */
function runEnvOf(ext: JsonObject): JsonObject {
  const x = ext[KEY];
  const run = isObject(x) ? x["run"] : undefined;
  const env = isObject(run) ? run["env"] : undefined;
  return isObject(env) ? env : {};
}

/**
 * The stage an `{{outputs.<stage>.<key>}}` reference names, when it names one. Shared with
 * `x-ofs.finally[].env`, which is checked the same way (`xofs-finally.ts`).
 */
export function referencedStage(value: Json): string | undefined {
  if (!isString(value)) return undefined;
  const parsed = envValue(value);
  return parsed.kind === "outputs" ? parsed.stage : undefined;
}

/**
 * On the expanded graph: every `{{outputs.<stage>.<key>}}` of an `x-ofs.run.env` names a stage
 * the blueprint has. A reference to a stage that does not exist can never resolve.
 */
export function checkRunEnvStages(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  if (!effective.blueprint) return [];
  const names = stageNames(effective.blueprint.root, new Set());
  const out: Diagnostic[] = [];
  const walk = (scope: Scope, at: string): void => {
    for (const stage of Object.values(scope.stages)) {
      const stageAt = pointer(at, "stages", stage.name);
      if (stage.kind === "scope") {
        walk(stage.scope, stageAt);
        continue;
      }
      for (const [name, value] of Object.entries(runEnvOf(stage.ext))) {
        const referenced = referencedStage(value);
        if (referenced === undefined || names.has(referenced)) continue;
        out.push(
          diag(
            "x-ofs/run-unknown-env-stage",
            `x-ofs.run.env.${name} reads the outputs of stage ${JSON.stringify(referenced)}, which the blueprint does not have`,
            {
              file,
              pointer: pointer(stageAt, KEY, "run", "env", name),
            },
          ),
        );
      }
    }
  };
  walk(effective.blueprint.root, "/blueprint");
  return out;
}
