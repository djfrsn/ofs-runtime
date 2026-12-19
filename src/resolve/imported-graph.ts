/**
 * Lenient checks of the raw graph a shared blueprint supplies. A component is not an OFS
 * document, so it is not schema-checked: these checks ask only for what expansion needs,
 * and fail with `extends/invalid-component`.
 */
import type { Json, JsonObject } from "../model/types.js";
import { checkGateXOfs, checkStageXOfs } from "../load/xofs.js";
import { isObject, isString } from "../load/json.js";
import { ResolveError } from "./errors.js";

/** A raw scope object whose shape `checkImportedScope` has checked. */
export type ScopeGraph = JsonObject & {
  worker: string;
  start: JsonObject;
  stages: JsonObject;
};

function fail(message: string): never {
  throw new ResolveError("extends/invalid-component", message);
}

/** Every stage object of a raw graph, depth first, with its scope. */
export function stagesOf(
  scope: JsonObject,
): { name: string; stage: JsonObject; scope: JsonObject }[] {
  const out: { name: string; stage: JsonObject; scope: JsonObject }[] = [];
  const stages = scope["stages"];
  if (!isObject(stages)) return out;
  for (const [name, stage] of Object.entries(stages)) {
    if (!isObject(stage)) continue;
    out.push({ name, stage, scope });
    out.push(...stagesOf(stage));
  }
  return out;
}

/** Lenient shape check of an imported scope (the component is not an OFS document). */
export function checkImportedScope(
  scope: JsonObject,
  where: string,
  isRoot: boolean,
): asserts scope is ScopeGraph {
  if (!isString(scope["worker"]) || scope["worker"].trim() === "")
    fail(
      `${where}: ${isRoot ? "the blueprint root" : "the scope"} needs a \`worker\``,
    );
  if (
    !isObject(scope["start"]) ||
    (!isString(scope["start"]["to"]) && !Array.isArray(scope["start"]["to"]))
  )
    fail(`${where}: needs \`start.to\``);
  if (!isObject(scope["stages"]) || Object.keys(scope["stages"]).length === 0)
    fail(`${where}: needs \`stages\``);
}

/** The `gates` of an imported stage, when present: a mapping of `{ prompt, outputs }`. */
function checkImportedGates(
  name: string,
  gates: Json | undefined,
  where: string,
): void {
  if (gates === undefined) return;
  if (!isObject(gates))
    fail(
      `${where}: stage ${JSON.stringify(name)}: \`gates\` must be a mapping`,
    );
  for (const [gate, value] of Object.entries(gates)) {
    if (
      !isObject(value) ||
      !isString(value["prompt"]) ||
      !isString(value["outputs"])
    )
      fail(
        `${where}: gate ${JSON.stringify(gate)} of stage ${JSON.stringify(name)} needs \`prompt\` and \`outputs\``,
      );
  }
}

/** Lenient shape check of an imported stage: an import, a nested scope or a leaf. */
export function checkImportedStage(
  name: string,
  stage: Json,
  where: string,
): asserts stage is JsonObject {
  if (!isObject(stage))
    fail(`${where}: stage ${JSON.stringify(name)} is not a mapping`);
  if (!isString(stage["to"]) && !Array.isArray(stage["to"]))
    fail(`${where}: stage ${JSON.stringify(name)} needs \`to\``);
  checkImportedGates(name, stage["gates"], where);
  if (isString(stage["extends"])) return;
  if (isObject(stage["stages"]))
    return checkImportedScope(
      stage,
      `${where}: stage ${JSON.stringify(name)}`,
      false,
    );
  if (!isString(stage["worker"]) || stage["worker"].trim() === "")
    fail(`${where}: stage ${JSON.stringify(name)} needs a \`worker\``);
  const prompt = stage["prompt"];
  if (!isString(prompt) && !(isObject(prompt) && isString(prompt["file"])))
    fail(
      `${where}: leaf stage ${JSON.stringify(name)} needs \`prompt\` (text or { file })`,
    );
}

/** Runs this runtime's `x-ofs` checks on an imported stage and its gates. */
export function checkImportedXOfs(
  name: string,
  stage: JsonObject,
  where: string,
): void {
  const problems = checkStageXOfs(stage, "component", `/${name}`);
  if (isObject(stage["gates"])) {
    for (const [gate, value] of Object.entries(stage["gates"]))
      if (isObject(value))
        problems.push(
          ...checkGateXOfs(value, "component", `/${name}/gates/${gate}`),
        );
  }
  const first = problems.find((d) => d.severity === "error");
  if (first)
    fail(
      `${where}: stage ${JSON.stringify(name)}: x-ofs${first.pointer ? ` at ${first.pointer}` : ""}: ${first.message}`,
    );
}
