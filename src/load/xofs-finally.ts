/**
 * Checks of `x-ofs.finally`, the steps the runtime runs when a task reaches an end, and of
 * `x-ofs.setup`, the steps it runs once before a task's first stage. The two lists are declared
 * the same way and checked by the same code, each with its own codes: the keys and fields of one
 * step, names unique in the list, nothing of the task spliced into a command, and the one place
 * the list may be declared (docs/execution.md, docs/validation.md).
 */
import { normalize, sep } from "node:path";
import { envValue } from "../exec/command-stage.js";
import {
  FINALLY_RESERVED_ENV_NAMES,
  type StepList,
} from "../exec/finally-steps.js";
import { folderNames } from "../exec/scratch.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  JsonObject,
} from "../model/types.js";
import { diag, type Code } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";
import { referencedStage, stageNames } from "./xofs-run.js";

const KEY = "x-ofs";

/** The lists, in the order they are checked. */
const LISTS: readonly StepList[] = ["finally", "setup"];

/** What differs between the two lists: their codes, and when their steps run. */
interface ListRules {
  unknownKey: Code;
  missingField: Code;
  duplicateName: Code;
  placeholder: Code;
  notOnBlueprint: Code;
  /** Why the list is declared once, on the blueprint. */
  runs: string;
}

const RULES = {
  finally: {
    unknownKey: "x-ofs/finally-unknown-key",
    missingField: "x-ofs/finally-missing-field",
    duplicateName: "x-ofs/finally-duplicate-name",
    placeholder: "x-ofs/finally-placeholder-in-command",
    notOnBlueprint: "x-ofs/finally-not-on-blueprint",
    runs: "the steps run when the task reaches an end, whatever stage it was in",
  },
  setup: {
    unknownKey: "x-ofs/setup-unknown-key",
    missingField: "x-ofs/setup-missing-field",
    duplicateName: "x-ofs/setup-duplicate-name",
    placeholder: "x-ofs/setup-placeholder-in-command",
    notOnBlueprint: "x-ofs/setup-not-on-blueprint",
    runs: "the steps run once for the task, before its first stage",
  },
} as const satisfies Record<StepList, ListRules>;

/** The codes that refuse a list declared somewhere other than the blueprint. */
export const NOT_ON_BLUEPRINT_CODES: ReadonlySet<string> = new Set(
  LISTS.map((list) => RULES[list].notOnBlueprint),
);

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

/** One step of one list, and how a message names it. */
interface StepAt {
  list: StepList;
  file: string;
  /** Pointer of the step. */
  at: string;
  /**
   * The step in a message. A step of `x-ofs.setup` is named (or numbered when it has no name),
   * so the error says which one; the words for `x-ofs.finally` are as they were.
   */
  label: string;
  /** The label with its article, at the head of a sentence. */
  subject: string;
  /** What an `env` entry's message names. */
  envLabel: string;
}

function stepAt(
  list: StepList,
  item: Json,
  index: number,
  file: string,
  at: string,
): StepAt {
  if (list === "finally") {
    const label = "x-ofs.finally step";
    return {
      list,
      file,
      at,
      label,
      subject: `an ${label}`,
      envLabel: "x-ofs.finally",
    };
  }
  const name = isObject(item) ? item["name"] : undefined;
  const label = `x-ofs.setup step ${isString(name) ? JSON.stringify(name) : index}`;
  return { list, file, at, label, subject: label, envLabel: label };
}

/** The list of a raw object, or undefined when it declares none. */
function listOf(value: Json | undefined, list: StepList): Json[] | undefined {
  const x = isObject(value) ? value[KEY] : undefined;
  const given = isObject(x) ? x[list] : undefined;
  return Array.isArray(given) ? given : undefined;
}

/** `{{` in a command or a folder: the author meant a value of the task, which `env` carries. */
function placeholder(
  entry: JsonObject,
  key: "command" | "cwd",
  step: StepAt,
): Diagnostic[] {
  const value = entry[key];
  if (!isString(value) || !value.includes("{{")) return [];
  return [
    diag(
      RULES[step.list].placeholder,
      `${step.label} ${key} holds \`{{\`: a value of the task never becomes part of the command's text; pass it in the step's env, which the command reads as a variable`,
      { file: step.file, pointer: pointer(step.at, key) },
    ),
  ];
}

/** Each `env` entry of a step: a name the runtime does not own, and a value it can resolve. */
function envValues(entry: JsonObject, step: StepAt): Diagnostic[] {
  const env = entry["env"];
  if (!isObject(env)) return [];
  const out: Diagnostic[] = [];
  for (const [name, value] of Object.entries(env)) {
    const where = { file: step.file, pointer: pointer(step.at, "env", name) };
    if (FINALLY_RESERVED_ENV_NAMES.includes(name)) {
      out.push(
        diag(
          "x-ofs/run-reserved-env-name",
          `${step.envLabel} env.${name} is set by the runtime for every step (${FINALLY_RESERVED_ENV_NAMES.join(", ")}); a step adds variables and cannot replace these`,
          where,
        ),
      );
      continue;
    }
    if (!isString(value) || envValue(value).kind !== "invalid") continue;
    out.push(
      diag(
        "x-ofs/run-invalid-env-reference",
        `${step.envLabel} env.${name} is neither a literal string nor exactly one reference ({{task.id}}, {{task.branch}}, {{task.target}} or {{outputs.<stage>.<key>}}), written with no spaces inside the braces`,
        where,
      ),
    );
  }
  return out;
}

/** One step: its keys, its required fields, its command and its env. */
function checkStep(item: Json, step: StepAt): Diagnostic[] {
  const rules = RULES[step.list];
  const { file, at } = step;
  if (!isObject(item)) {
    return [
      diag(
        rules.missingField,
        `${step.subject} is a mapping with a name, a shell and a command`,
        { file, pointer: at },
      ),
    ];
  }
  const out: Diagnostic[] = [];
  for (const key of Object.keys(item)) {
    if (STEP_KEYS.includes(key)) continue;
    out.push(
      diag(
        rules.unknownKey,
        `${step.label} key ${JSON.stringify(key)} is not one of ${STEP_KEYS.join(", ")}`,
        { file, pointer: pointer(at, key) },
      ),
    );
  }
  for (const key of REQUIRED) {
    if (item[key] !== undefined) continue;
    out.push(
      diag(rules.missingField, `${step.subject} needs a ${key}`, {
        file,
        pointer: at,
      }),
    );
  }
  out.push(...placeholder(item, "command", step));
  out.push(...placeholder(item, "cwd", step));
  out.push(...envValues(item, step));
  return out;
}

/** One list on the blueprint: each step, and no two steps with the same name. */
function checkList(
  blueprint: Json | undefined,
  list: StepList,
  file: string,
  blueprintPointer: string,
): Diagnostic[] {
  const given = listOf(blueprint, list);
  if (given === undefined) return [];
  const at = pointer(blueprintPointer, KEY, list);
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const [i, item] of given.entries()) {
    const stepPointer = pointer(at, i);
    out.push(...checkStep(item, stepAt(list, item, i, file, stepPointer)));
    const name = isObject(item) ? item["name"] : undefined;
    if (!isString(name)) continue;
    if (seen.has(name)) {
      out.push(
        diag(
          RULES[list].duplicateName,
          `step name ${JSON.stringify(name)} is used twice in x-ofs.${list}`,
          { file, pointer: pointer(stepPointer, "name") },
        ),
      );
    }
    seen.add(name);
  }
  return out;
}

/**
 * `x-ofs.finally` and `x-ofs.setup` on the blueprint object of factory.yaml: each step, and no
 * two steps of a list with the same name. `blueprintPointer` points at the blueprint.
 */
export function checkFinally(
  blueprint: Json | undefined,
  file: string,
  blueprintPointer: string,
): Diagnostic[] {
  return LISTS.flatMap((list) =>
    checkList(blueprint, list, file, blueprintPointer),
  );
}

/**
 * On the expanded graph: every `{{outputs.<stage>.<key>}}` of an `x-ofs.finally[].env` or
 * `x-ofs.setup[].env` names a stage the blueprint has. A reference to a stage that does not exist
 * can never resolve, unlike one to a stage that exists but never ran in this task, which resolves
 * to the empty string (docs/execution.md) — that case is not an error. Mirrors
 * `checkRunEnvStages` (`src/load/xofs-run.ts`), which checks the same thing for `x-ofs.run.env`.
 */
function checkFinallyEnvStages(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const blueprint = effective.blueprint;
  if (!blueprint) return [];
  const names = stageNames(blueprint.root, new Set());
  const out: Diagnostic[] = [];
  for (const list of LISTS) {
    const given = listOf(blueprint.ext, list) ?? [];
    const at = pointer("/blueprint", KEY, list);
    for (const [i, item] of given.entries()) {
      if (!isObject(item)) continue;
      const env = item["env"];
      if (!isObject(env)) continue;
      const step = stepAt(list, item, i, file, pointer(at, i));
      for (const [name, value] of Object.entries(env)) {
        const referenced = referencedStage(value);
        if (referenced === undefined || names.has(referenced)) continue;
        out.push(
          diag(
            "x-ofs/run-unknown-env-stage",
            `${step.envLabel} env.${name} reads the outputs of stage ${JSON.stringify(referenced)}, which the blueprint does not have`,
            { file, pointer: pointer(step.at, "env", name) },
          ),
        );
      }
    }
  }
  return out;
}

/**
 * A step whose `cwd` is the folder of the factory's one repository: it starts there without it
 * (docs/execution.md). With several repositories the name is needed.
 */
function checkStepFolders(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const [repo, ...others] = folderNames(
    effective.repositories.filter((r) => r.deferred !== true),
  );
  if (repo === undefined || others.length > 0) return [];
  const out: Diagnostic[] = [];
  for (const list of LISTS) {
    const given = listOf(effective.blueprint?.ext, list) ?? [];
    for (const [i, item] of given.entries()) {
      const cwd = isObject(item) ? item["cwd"] : undefined;
      if (!isString(cwd) || normalize(`${cwd}/`) !== repo + sep) continue;
      const at = pointer("/blueprint", KEY, list, i);
      const { label } = stepAt(list, item, i, file, at);
      out.push(
        diag(
          "x-ofs/step-cwd-not-needed",
          `${label} has the repository's folder as its cwd (${JSON.stringify(cwd)}): a step starts there without it, so the line can go`,
          { file, pointer: pointer(at, "cwd") },
        ),
      );
    }
  }
  return out;
}

/** The checks of both lists that need the expanded graph or the factory's repositories. */
export function checkExpandedSteps(effective: EffectiveFactory): Diagnostic[] {
  return [...checkFinallyEnvStages(effective), ...checkStepFolders(effective)];
}

/**
 * `x-ofs.finally` or `x-ofs.setup` anywhere the runtime does not read it: a stage, a gate, an
 * edge, an MCP server entry, the factory itself, a worker, a scorer or a benchmark task. The
 * steps belong to the whole task, so they are declared once, on the blueprint. `where` names the
 * place in the message. Refused rather than ignored in silence: a step that never runs is worse
 * than an error.
 */
export function refuseFinally(
  value: Json | undefined,
  where: string,
  file: string,
  xofsPointer: string,
): Diagnostic[] {
  if (!isObject(value)) return [];
  return LISTS.filter((list) => value[list] !== undefined).map((list) =>
    diag(
      RULES[list].notOnBlueprint,
      `x-ofs.${list} on ${where}: ${RULES[list].runs}, so they are declared once, as x-ofs.${list} on the blueprint`,
      { file, pointer: pointer(xofsPointer, list) },
    ),
  );
}

/**
 * `x-ofs.finally` or `x-ofs.setup` on any `x-ofs` of the factory document that the checks by
 * place did not name. The schema lets an `x-` key through in more places than the runtime reads
 * (defaults, entries of lists), and each review of this rule found one more of them: so the whole
 * document is walked, and every `x-ofs` but the blueprint's is refused. A value inside an `x-ofs`
 * is the factory's own data (an output schema, an environment) and is not walked.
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
