/**
 * Validation of this runtime's `x-ofs` extension values (see docs/architecture.md).
 * Exported per location so the resolver can run it on imported graphs too.
 */
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  JsonObject,
  Scope,
} from "../model/types.js";
import { walkRawStages } from "./blueprint-walk.js";
import { diag } from "./codes.js";
import { indexedObjects, isObject, isString, pointer } from "./json.js";
import { AUTOMATION_KEYS } from "./rules/watch.js";
import { checkJsonSchema, validateXOfs } from "./schemas.js";
import { checkTurn } from "./turn-settings.js";
import { checkEdgeList } from "./xofs-edge.js";
import { checkStageDocuments } from "./xofs-documents.js";
import {
  checkFinally,
  NOT_ON_BLUEPRINT_CODES,
  refuseFinally,
  refuseFinallyElsewhere,
} from "./xofs-finally.js";
import {
  checkFactoryTaskTag,
  checkFactoryTracker,
  checkStageDeliver,
} from "./xofs-deliver.js";
import { checkStageReadOnly } from "./xofs-read-only.js";
import { STAGE_ICONS, STAGE_TINTS } from "../app/stage-looks.js";
import { checkStageRun } from "./xofs-run.js";

// The rules of `x-ofs.atVisitLimit` and of the gate name the runtime keeps live next door;
// `src/resolve/check.ts` takes every x-ofs rule of the expanded graph from this module.
export { checkVisitLimits } from "./xofs-visit-limit.js";

const KEY = "x-ofs";

/** Validates `x-ofs` on one stage object (shape and semantics). `stagePointer` points at the stage. */
export function checkStageXOfs(
  stage: JsonObject,
  file: string,
  stagePointer: string,
): Diagnostic[] {
  const value = stage[KEY];
  if (value === undefined) return [];
  const at = pointer(stagePointer, KEY);
  const schemaProblems = validateXOfs("stage", value, file, at);
  // `finally` on a stage is an unknown key to the schema too; its own diagnostic says where the
  // steps belong, so it is reported beside the schema's.
  const misplaced = refuseFinally(value, "a stage", file, at);
  if (schemaProblems.length > 0 || !isObject(value))
    return [...schemaProblems, ...misplaced];
  const out = [...misplaced, ...checkStageRun(stage, file, stagePointer)];
  out.push(...checkStageDeliver(stage, file, stagePointer));
  out.push(...checkStageDocuments(stage, file, stagePointer));
  out.push(...checkStageReadOnly(stage, file, stagePointer));
  // Decisions are recorded by the turn of a leaf stage whose outputs are its own.
  const without = ["run", "review", "deliver"].find((k) => value[k]);
  if (value["decisions"] === true && (without || isObject(stage["stages"])))
    out.push(
      diag(
        "x-ofs/decisions-misplaced",
        `x-ofs.decisions ${without ? `next to x-ofs.${without}` : "on a stage that holds nested stages"}: only the turn of a leaf stage with outputs of its own can record decisions`,
        { file, pointer: pointer(at, "decisions") },
      ),
    );
  out.push(...checkUi(value, `stage ${lastOf(stagePointer)}`, file, at));
  out.push(...duplicateCheckNames(value, file, at, "stage"));
  out.push(...checkTurn(value["turn"], file, pointer(at, "turn")));
  if (value["outputSchema"] !== undefined) {
    const problem = checkJsonSchema(value["outputSchema"]);
    if (problem !== undefined)
      out.push(
        diag(
          "x-ofs/invalid-output-schema",
          `not a valid JSON Schema: ${problem}`,
          { file, pointer: pointer(at, "outputSchema") },
        ),
      );
  }
  return out;
}

/**
 * Validates the shape of `x-ofs` on one gate object. The `when` / `openIf` exclusion is a
 * graph rule and lives in `checkEffective`.
 */
export function checkGateXOfs(
  gate: JsonObject,
  file: string,
  gatePointer: string,
): Diagnostic[] {
  const value = gate[KEY];
  if (value === undefined) return [];
  const at = pointer(gatePointer, KEY);
  const problems = [
    ...validateXOfs("gate", value, file, at),
    ...refuseFinally(value, "a gate", file, at),
  ];
  if (problems.length > 0 || !isObject(value)) return problems;
  return checkUi(value, gateName(gate, gatePointer), file, at);
}

/** What a gate is called in a message: its name, and the stage it belongs to. */
function gateName(gate: JsonObject, gatePointer: string): string {
  const stage = gatePointer.split("/").at(-3) ?? "";
  const name = isString(gate["name"]) ? gate["name"] : lastOf(gatePointer);
  return `gate ${name} of stage ${stage}`;
}

/** Check names unique within one `x-ofs.checks` list (`at` points at the `x-ofs` value). */
function duplicateCheckNames(
  value: JsonObject,
  file: string,
  at: string,
  where: string,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const [check, i] of indexedObjects(value["checks"])) {
    const name = check["name"];
    if (!isString(name)) continue;
    if (seen.has(name))
      out.push(
        diag(
          "x-ofs/duplicate-check-name",
          `check name ${JSON.stringify(name)} is used twice in this ${where}`,
          { file, pointer: pointer(at, "checks", i, "name") },
        ),
      );
    seen.add(name);
  }
  return out;
}

/**
 * A check declared on a stage that holds nested stages would never run: only a leaf stage
 * reaches the executor's checks step, and a wrapper stage ends with its gates
 * (`src/exec/executor.ts`, `stepChecks` and `follow`). Refused rather than skipped in silence
 * (decision 223). A stage's kind is known on the expanded graph only, so this rule runs there.
 */
export function checkStageChecks(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const walk = (scope: Scope, at: string): void => {
    for (const stage of Object.values(scope.stages)) {
      const stageAt = pointer(at, "stages", stage.name);
      if (stage.kind !== "scope") continue;
      const value = stage.ext[KEY];
      const checks = isObject(value) ? value["checks"] : undefined;
      if (Array.isArray(checks) && checks.length > 0) {
        out.push(
          diag(
            "x-ofs/checks-on-scope-stage",
            `x-ofs.checks on stage ${JSON.stringify(stage.name)} would never run: the stage holds nested stages, and only a leaf stage runs checks; declare the checks on a stage inside it`,
            { file, pointer: pointer(stageAt, KEY, "checks") },
          ),
        );
      }
      walk(stage.scope, stageAt);
    }
  };
  if (effective.blueprint) walk(effective.blueprint.root, "/blueprint");
  return out;
}

/** `x-ofs` in a scorer's frontmatter (validation thresholds, judge re-asks). */
export function checkScorerXOfs(data: JsonObject, file: string): Diagnostic[] {
  const value = data[KEY];
  if (value === undefined) return [];
  const at = pointer("", KEY);
  return [
    ...validateXOfs("scorer", value, file, at),
    ...refuseFinally(value, "a scorer", file, at),
  ];
}

/** `x-ofs` in a worker's frontmatter (its role). `finally` belongs on the blueprint, not here. */
export function checkWorkerXOfs(data: JsonObject, file: string): Diagnostic[] {
  const value = data[KEY];
  if (value === undefined) return [];
  const at = pointer("", KEY);
  return [
    ...validateXOfs("worker", value, file, at),
    ...refuseFinally(value, "a worker", file, at),
  ];
}

/**
 * `x-ofs.poll` in an automation's frontmatter (docs/execution.md); its rules are in
 * `rules/automations.ts`. A key the runtime does not read there (`AUTOMATION_KEYS`) is a warning:
 * such keys were accepted before poll triggers existed, and a factory that holds one still runs.
 */
export function checkAutomationXOfs(
  data: JsonObject,
  file: string,
): Diagnostic[] {
  const value = data[KEY];
  if (!isObject(value)) return [];
  const unread = Object.keys(value)
    .filter((key) => !AUTOMATION_KEYS.some((read) => read === key))
    .map((key) =>
      diag(
        "automations/unknown-setting",
        `x-ofs.${key} of an automation does nothing: this runtime reads only ${AUTOMATION_KEYS.join(" and ")} there; correct the name, or remove it`,
        { file, pointer: pointer("", KEY, key) },
      ),
    );
  if (value["poll"] === undefined) return unread;
  return [
    ...validateXOfs("poll", value["poll"], file, pointer("", KEY, "poll")),
    ...unread,
  ];
}

/** `x-ofs` in a benchmark suite's `suite.yaml` (the time limit of a trial). */
export function checkBenchmarkSuiteXOfs(
  data: JsonObject,
  file: string,
): Diagnostic[] {
  const value = data[KEY];
  if (value === undefined) return [];
  const at = pointer("", KEY);
  return [
    ...validateXOfs("benchmarkSuite", value, file, at),
    ...refuseFinally(value, "a benchmark suite", file, at),
  ];
}

/** `x-ofs` in a benchmark task file (outcome checks, exam files, names, scripted gate answers). */
export function checkBenchmarkTaskXOfs(
  data: JsonObject,
  file: string,
): Diagnostic[] {
  const value = data[KEY];
  if (value === undefined) return [];
  const at = pointer("", KEY);
  const schemaProblems = validateXOfs("benchmarkTask", value, file, at);
  const misplaced = refuseFinally(value, "a benchmark task", file, at);
  if (schemaProblems.length > 0 || !isObject(value))
    return [...schemaProblems, ...misplaced];
  return [...misplaced, ...duplicateCheckNames(value, file, at, "task")];
}

/** `x-ofs.defaults.turn` of the factory; its shape has already been checked. */
function factoryTurn(value: Json, file: string, at: string): Diagnostic[] {
  if (!isObject(value)) return [];
  const defaults = value["defaults"];
  if (!isObject(defaults)) return [];
  return checkTurn(defaults["turn"], file, pointer(at, "defaults", "turn"));
}

function checkFactoryXOfs(factory: JsonObject, file: string): Diagnostic[] {
  const value: Json | undefined = factory[KEY];
  if (value === undefined) return [];
  const at = pointer("", KEY);
  const problems = validateXOfs("factory", value, file, at);
  const misplaced = refuseFinally(value, "the factory", file, at);
  return problems.length > 0
    ? [...problems, ...misplaced]
    : [
        ...misplaced,
        ...factoryTurn(value, file, at),
        ...checkFactoryTracker(value, file, at),
        ...checkFactoryTaskTag(value, file, at),
      ];
}

/** `x-ofs` on the `blueprint` object of factory.yaml: its shape, and the `finally` steps. */
function checkBlueprintXOfs(factory: JsonObject, file: string): Diagnostic[] {
  const blueprint = factory["blueprint"];
  const value = isObject(blueprint) ? blueprint[KEY] : undefined;
  if (value === undefined) return [];
  const at = pointer("/blueprint", KEY);
  const problems = validateXOfs("blueprint", value, file, at);
  return problems.length > 0
    ? problems
    : checkFinally(blueprint, file, "/blueprint");
}

/** Validates `x-ofs` on each entry of an `mcpServers` map. `mapPointer` points at the map. */
export function checkMcpServersXOfs(
  servers: Json | undefined,
  file: string,
  mapPointer: string,
): Diagnostic[] {
  if (!isObject(servers)) return [];
  const out: Diagnostic[] = [];
  for (const [name, entry] of Object.entries(servers)) {
    if (!isObject(entry) || entry[KEY] === undefined) continue;
    const at = pointer(mapPointer, name, KEY);
    out.push(
      ...validateXOfs("mcpServer", entry[KEY], file, at),
      // `finally` on an MCP server entry is an unknown key to the schema too; its own diagnostic
      // says where the steps belong, so it is reported beside the schema's.
      ...refuseFinally(entry[KEY], "an MCP server entry", file, at),
    );
  }
  return out;
}

/** The `start.to` list of one scope object (the blueprint root or a nested-scope stage). */
function startEdges(
  scope: Json | undefined,
  at: string,
  file: string,
): Diagnostic[] {
  const start = isObject(scope) ? scope["start"] : undefined;
  if (!isObject(start)) return [];
  return checkEdgeList(start["to"], file, pointer(at, "start", "to"));
}

/** Every `x-ofs` value of factory.yaml: the factory itself, its worker defaults, its MCP server entries, each stage, each gate and each edge. */
export function checkAllXOfs(factory: JsonObject, file: string): Diagnostic[] {
  const out = checkFactoryXOfs(factory, file);
  out.push(...checkBlueprintXOfs(factory, file));
  out.push(...startEdges(factory["blueprint"], "/blueprint", file));
  out.push(...checkMcpServersXOfs(factory["mcpServers"], file, "/mcpServers"));
  const defaults = factory["workerDefaults"];
  if (isObject(defaults)) {
    out.push(
      ...checkMcpServersXOfs(
        defaults["mcpServers"],
        file,
        "/workerDefaults/mcpServers",
      ),
      // `finally` on workerDefaults is an unknown key to no schema (workerDefaults allows any
      // `x-` key through), so this is the only diagnostic that says where the steps belong.
      ...refuseFinally(
        defaults[KEY],
        "worker defaults",
        file,
        pointer("/workerDefaults", KEY),
      ),
    );
  }
  walkRawStages(
    factory["blueprint"],
    "/blueprint",
    ({ stage, pointer: stagePointer }) => {
      out.push(...checkStageXOfs(stage, file, stagePointer));
      out.push(
        ...checkEdgeList(stage["to"], file, pointer(stagePointer, "to")),
        ...startEdges(stage, stagePointer, file),
      );
      const gates = stage["gates"];
      if (!isObject(gates)) return;
      for (const [name, gate] of Object.entries(gates)) {
        if (isObject(gate))
          out.push(
            ...checkGateXOfs(gate, file, pointer(stagePointer, "gates", name)),
          );
      }
    },
  );
  // Every other `x-ofs` of the document, so a place nobody listed is still refused.
  const reported = new Set(
    out
      .filter((d) => NOT_ON_BLUEPRINT_CODES.has(d.code))
      .map((d) => d.pointer ?? ""),
  );
  out.push(...refuseFinallyElsewhere(factory, file, reported));
  return out;
}

// ----- x-ofs.ui: the icon and the tint of a stage or a gate in the control room's Blueprint -----
// The schema holds its shape; the names are checked here, against the one list, so that the
// message can say which stage, which value, and what the list holds. A name that is not in the
// list is a warning: how a stage is drawn stops no task. Here and not in a module of its own:
// every command that validates loads this file, and a module more would be one more for each of them
// to load; the list itself is one, since the control room's page reads it too.

/**
 * `ui` of one `x-ofs` value whose shape the schema has accepted. `what` names the stage or the
 * gate ("stage plan", "gate approve of stage plan"); `at` points at the `x-ofs` value.
 */
function checkUi(
  xofs: JsonObject,
  what: string,
  file: string,
  at: string,
): Diagnostic[] {
  const ui = xofs["ui"];
  if (!isObject(ui)) return [];
  const out: Diagnostic[] = [];
  const { icon, tint } = ui;
  if (isString(icon) && !STAGE_ICONS.some((known) => known === icon))
    out.push(
      diag(
        "x-ofs/unknown-icon",
        `${what}: x-ofs.ui.icon is ${JSON.stringify(icon)}, which is no icon of the control room; it is one of ${STAGE_ICONS.join(", ")}`,
        { file, pointer: pointer(at, "ui", "icon") },
      ),
    );
  if (isString(tint) && !STAGE_TINTS.some((known) => known === tint))
    out.push(
      diag(
        "x-ofs/unknown-tint",
        `${what}: x-ofs.ui.tint is ${JSON.stringify(tint)}, which is no tint of the control room; it is one of ${STAGE_TINTS.join(", ")}`,
        { file, pointer: pointer(at, "ui", "tint") },
      ),
    );
  return out;
}

/** The last name of a pointer: the stage's, for one that points at a stage. */
const lastOf = (at: string): string =>
  (at.split("/").at(-1) ?? "").replaceAll("~1", "/").replaceAll("~0", "~");
