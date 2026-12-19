/**
 * Validation of this runtime's `x-ofs` extension values (see docs/architecture.md).
 * Exported per location so the resolver can run it on imported graphs too.
 */
import type { Diagnostic, Json, JsonObject } from "../model/types.js";
import { walkRawStages } from "./blueprint-walk.js";
import { diag } from "./codes.js";
import { indexedObjects, isObject, pointer } from "./json.js";
import { checkJsonSchema, validateXOfsShape } from "./schemas.js";
import { checkTurn } from "./turn-settings.js";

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
  const shape = validateXOfsShape("stage", value, file, at);
  if (shape.length > 0 || !isObject(value)) return shape;
  const out: Diagnostic[] = [];
  const seen = new Set<string>();
  for (const [check, i] of indexedObjects(value.checks)) {
    const name = check.name;
    if (typeof name !== "string") continue;
    if (seen.has(name))
      out.push(
        diag(
          "x-ofs/duplicate-check-name",
          `check name ${JSON.stringify(name)} is used twice in this stage`,
          { file, pointer: pointer(at, "checks", i, "name") },
        ),
      );
    seen.add(name);
  }
  out.push(...checkTurn(value["turn"], file, pointer(at, "turn")));
  if (value.outputSchema !== undefined) {
    const problem = checkJsonSchema(value.outputSchema);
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
  return validateXOfsShape("gate", value, file, pointer(gatePointer, KEY));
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
  for (const [check, i] of indexedObjects(value.checks)) {
    const name = check.name;
    if (typeof name !== "string") continue;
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

/** `x-ofs` in a scorer's frontmatter (validation thresholds, judge re-asks). */
export function checkScorerXOfs(data: JsonObject, file: string): Diagnostic[] {
  const value = data[KEY];
  if (value === undefined) return [];
  return validateXOfsShape("scorer", value, file, pointer("", KEY));
}

/** `x-ofs` in a benchmark task file (outcome checks, scripted gate answers). */
export function checkBenchmarkTaskXOfs(
  data: JsonObject,
  file: string,
): Diagnostic[] {
  const value = data[KEY];
  if (value === undefined) return [];
  const at = pointer("", KEY);
  const shape = validateXOfsShape("benchmarkTask", value, file, at);
  if (shape.length > 0 || !isObject(value)) return shape;
  return duplicateCheckNames(value, file, at, "task");
}

/** `x-ofs.defaults.turn` of the factory; its shape has already been checked. */
function factoryTurn(value: Json, file: string, at: string): Diagnostic[] {
  if (!isObject(value)) return [];
  const defaults = value["defaults"];
  if (!isObject(defaults)) return [];
  return checkTurn(defaults["turn"], file, pointer(at, "defaults", "turn"));
}

export function checkFactoryXOfs(
  factory: JsonObject,
  file: string,
): Diagnostic[] {
  const value: Json | undefined = factory[KEY];
  if (value === undefined) return [];
  const at = pointer("", KEY);
  const problems = validateXOfsShape("factory", value, file, at);
  return problems.length > 0 ? problems : factoryTurn(value, file, at);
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
    out.push(
      ...validateXOfsShape(
        "mcpServer",
        entry[KEY],
        file,
        pointer(mapPointer, name, KEY),
      ),
    );
  }
  return out;
}

/** Every `x-ofs` value of factory.yaml: the factory itself, its MCP server entries, each stage and each gate. */
export function checkAllXOfs(factory: JsonObject, file: string): Diagnostic[] {
  const out = checkFactoryXOfs(factory, file);
  out.push(...checkMcpServersXOfs(factory.mcpServers, file, "/mcpServers"));
  const defaults = factory.workerDefaults;
  if (isObject(defaults))
    out.push(
      ...checkMcpServersXOfs(
        defaults.mcpServers,
        file,
        "/workerDefaults/mcpServers",
      ),
    );
  walkRawStages(
    factory.blueprint,
    "/blueprint",
    ({ stage, pointer: stagePointer }) => {
      out.push(...checkStageXOfs(stage, file, stagePointer));
      const gates = stage.gates;
      if (!isObject(gates)) return;
      for (const [name, gate] of Object.entries(gates)) {
        if (isObject(gate))
          out.push(
            ...checkGateXOfs(gate, file, pointer(stagePointer, "gates", name)),
          );
      }
    },
  );
  return out;
}
