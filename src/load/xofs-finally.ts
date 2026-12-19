/**
 * Checks of `x-ofs.finally`, the steps the runtime runs when a task reaches an end: the keys and
 * fields of one step, names unique in the list, nothing of the task spliced into a command, and
 * the one place the list may be declared (docs/execution.md, docs/validation.md).
 */
import { envValue } from "../exec/command-stage.js";
import { FINALLY_RESERVED_ENV_NAMES } from "../exec/finally-steps.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  JsonObject,
} from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";
import { referencedStage, stageNames } from "./xofs-run.js";

const KEY = "x-ofs";

/** The keys one step may carry; everything else is refused by name. */
const STEP_KEYS: readonly string[] = [
  "name",
  "shell",
  "command",
  "cwd",
  "timeoutSeconds",
  "env",
];

/** The fields a step cannot do without. */
const REQUIRED: readonly string[] = ["name", "shell", "command"];

/** `x-ofs.finally` of a raw object, or undefined when it declares none. */
function listOf(value: Json | undefined): Json[] | undefined {
  const x = isObject(value) ? value[KEY] : undefined;
  const list = isObject(x) ? x["finally"] : undefined;
  return Array.isArray(list) ? list : undefined;
}

/** `{{` in a command or a folder: the author meant a value of the task, which `env` carries. */
function placeholder(
  entry: JsonObject,
  key: "command" | "cwd",
  file: string,
  at: string,
): Diagnostic[] {
  const value = entry[key];
  if (!isString(value) || !value.includes("{{")) return [];
  return [
    diag(
      "x-ofs/finally-placeholder-in-command",
      `x-ofs.finally step ${key} holds \`{{\`: a value of the task never becomes part of the command's text; pass it in the step's env, which the command reads as a variable`,
      { file, pointer: pointer(at, key) },
    ),
  ];
}

/** Each `env` entry of a step: a name the runtime does not own, and a value it can resolve. */
function envValues(entry: JsonObject, file: string, at: string): Diagnostic[] {
  const env = entry["env"];
  if (!isObject(env)) return [];
  const out: Diagnostic[] = [];
  for (const [name, value] of Object.entries(env)) {
    const where = { file, pointer: pointer(at, "env", name) };
    if (FINALLY_RESERVED_ENV_NAMES.includes(name)) {
      out.push(
        diag(
          "x-ofs/run-reserved-env-name",
          `x-ofs.finally env.${name} is set by the runtime for every step (${FINALLY_RESERVED_ENV_NAMES.join(", ")}); a step adds variables and cannot replace these`,
          where,
        ),
      );
      continue;
    }
    if (!isString(value) || envValue(value).kind !== "invalid") continue;
    out.push(
      diag(
        "x-ofs/run-invalid-env-reference",
        `x-ofs.finally env.${name} is neither a literal string nor exactly one reference ({{task.id}}, {{task.branch}} or {{outputs.<stage>.<key>}}), written with no spaces inside the braces`,
        where,
      ),
    );
  }
  return out;
}

/** One step: its keys, its required fields, its command and its env. */
function checkStep(item: Json, file: string, at: string): Diagnostic[] {
  if (!isObject(item)) {
    return [
      diag(
        "x-ofs/finally-missing-field",
        "an x-ofs.finally step is a mapping with a name, a shell and a command",
        {
          file,
          pointer: at,
        },
      ),
    ];
  }
  const out: Diagnostic[] = [];
  for (const key of Object.keys(item)) {
    if (STEP_KEYS.includes(key)) continue;
    out.push(
      diag(
        "x-ofs/finally-unknown-key",
        `x-ofs.finally step key ${JSON.stringify(key)} is not one of ${STEP_KEYS.join(", ")}`,
        { file, pointer: pointer(at, key) },
      ),
    );
  }
  for (const key of REQUIRED) {
    if (item[key] !== undefined) continue;
    out.push(
      diag(
        "x-ofs/finally-missing-field",
        `an x-ofs.finally step needs a ${key}`,
        { file, pointer: at },
      ),
    );
  }
  out.push(...placeholder(item, "command", file, at));
  out.push(...placeholder(item, "cwd", file, at));
  out.push(...envValues(item, file, at));
  return out;
}

/**
 * `x-ofs.finally` on the blueprint object of factory.yaml: each step, and no two steps with the
 * same name. `blueprintPointer` points at the blueprint.
 */
export function checkFinally(
  blueprint: Json | undefined,
  file: string,
  blueprintPointer: string,
): Diagnostic[] {
  const list = listOf(blueprint);
  if (list === undefined) return [];
  const at = pointer(blueprintPointer, KEY, "finally");
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const [i, item] of list.entries()) {
    const stepAt = pointer(at, i);
    out.push(...checkStep(item, file, stepAt));
    const name = isObject(item) ? item["name"] : undefined;
    if (!isString(name)) continue;
    if (seen.has(name)) {
      out.push(
        diag(
          "x-ofs/finally-duplicate-name",
          `step name ${JSON.stringify(name)} is used twice in x-ofs.finally`,
          { file, pointer: pointer(stepAt, "name") },
        ),
      );
    }
    seen.add(name);
  }
  return out;
}

/**
 * On the expanded graph: every `{{outputs.<stage>.<key>}}` of an `x-ofs.finally[].env` names a
 * stage the blueprint has. A reference to a stage that does not exist can never resolve, unlike
 * one to a stage that exists but never ran in this task, which resolves to the empty string
 * (docs/execution.md) — that case is not an error. Mirrors `checkRunEnvStages`
 * (`src/load/xofs-run.ts`), which checks the same thing for `x-ofs.run.env`.
 */
export function checkFinallyEnvStages(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  if (!effective.blueprint) return [];
  const list = listOf(effective.blueprint.ext);
  if (list === undefined) return [];
  const names = stageNames(effective.blueprint.root, new Set());
  const at = pointer("/blueprint", KEY, "finally");
  const out: Diagnostic[] = [];
  for (const [i, item] of list.entries()) {
    if (!isObject(item)) continue;
    const env = item["env"];
    if (!isObject(env)) continue;
    const stepAt = pointer(at, i);
    for (const [name, value] of Object.entries(env)) {
      const referenced = referencedStage(value);
      if (referenced === undefined || names.has(referenced)) continue;
      out.push(
        diag(
          "x-ofs/run-unknown-env-stage",
          `x-ofs.finally env.${name} reads the outputs of stage ${JSON.stringify(referenced)}, which the blueprint does not have`,
          { file, pointer: pointer(stepAt, "env", name) },
        ),
      );
    }
  }
  return out;
}

/**
 * `x-ofs.finally` anywhere the runtime does not read it: a stage, a gate, an edge, an MCP server
 * entry, the factory itself, a worker, a scorer or a benchmark task. The steps belong to the whole
 * task, so they are declared once, on the blueprint. `where` names the place in the message.
 * Refused rather than ignored in silence: a cleanup step that never runs is worse than an error.
 */
export function refuseFinally(
  value: Json | undefined,
  where: string,
  file: string,
  xofsPointer: string,
): Diagnostic[] {
  if (!isObject(value) || value["finally"] === undefined) return [];
  return [
    diag(
      "x-ofs/finally-not-on-blueprint",
      `x-ofs.finally on ${where}: the steps run when the task reaches an end, whatever stage it was in, so they are declared once, as x-ofs.finally on the blueprint`,
      { file, pointer: pointer(xofsPointer, "finally") },
    ),
  ];
}

/**
 * `x-ofs.finally` on any `x-ofs` of the factory document that the checks by place did not name.
 * The schema lets an `x-` key through in more places than the runtime reads (defaults, entries
 * of lists), and each review of this rule found one more of them: so the whole document is
 * walked, and every `x-ofs` but the blueprint's is refused. A value inside an `x-ofs` is the
 * factory's own data (an output schema, an environment) and is not walked.
 */
export function refuseFinallyElsewhere(
  document: Json,
  file: string,
  reported: ReadonlySet<string>,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const walk = (value: Json, at: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, pointer(at, String(i))));
      return;
    }
    if (!isObject(value)) return;
    for (const [key, held] of Object.entries(value)) {
      const here = pointer(at, key);
      if (key !== "x-ofs") {
        walk(held, here);
        continue;
      }
      if (here === "/blueprint/x-ofs") continue;
      for (const d of refuseFinally(held, `the x-ofs at ${here}`, file, here))
        if (!reported.has(d.pointer ?? "")) out.push(d);
    }
  };
  walk(document, "");
  return out;
}
