/**
 * The customisations of one import (§5.3): `params`, `staffing` and `gateOverrides`, each
 * applied to the import's expanded raw graph. (`workers` replacements need the resolver
 * and live with the expander.)
 */
import type { Json, JsonObject } from "../model/types.js";
import { isObject, isString } from "../load/json.js";
import { ResolveError } from "./errors.js";
import {
  checkParam,
  ParamError,
  type ParamValue,
  type ParsedPrompt,
} from "./params.js";

/** An imported leaf stage, its prompt template and the parameter values set so far. */
export interface ImportedLeaf {
  stage: JsonObject;
  template: ParsedPrompt;
  values: Map<string, ParamValue>;
}

/** The stages one import supplies, by name, and the reference it was imported by. */
export interface ImportStages {
  ref: string;
  byName: Map<string, JsonObject>;
}

/** A customisation names a stage the import does not supply. */
function unknownStage(
  stages: ImportStages,
  key: string,
  stage: string,
): ResolveError {
  return new ResolveError(
    "extends/unknown-stage",
    `${stages.ref} supplies no stage named ${JSON.stringify(stage)}; its stages: ${[...stages.byName.keys()].join(", ")}`,
    [key, stage],
  );
}

/** Sets one parameter of an imported leaf, reporting a bad value at `params.<stage>.<param>`. */
function setParam(
  leaf: ImportedLeaf,
  stage: string,
  param: string,
  value: Json,
  ref: string,
): void {
  try {
    leaf.values.set(param, checkParam(leaf.template, param, value));
  } catch (err) {
    if (err instanceof ParamError)
      throw new ResolveError(
        err.code,
        `stage ${JSON.stringify(stage)} of ${ref}: ${err.message}`,
        ["params", stage, param],
      );
    throw err;
  }
}

/** `params.<stage>.<param>: <value>`: fills parameters of imported leaf prompts. */
export function applyParams(
  params: JsonObject,
  leaves: ReadonlyMap<string, ImportedLeaf>,
  stages: ImportStages,
): void {
  for (const [stage, values] of Object.entries(params)) {
    if (!stages.byName.has(stage)) throw unknownStage(stages, "params", stage);
    const leaf = leaves.get(stage);
    if (!leaf)
      throw new ResolveError(
        "extends/unknown-stage",
        `stage ${JSON.stringify(stage)} of ${stages.ref} has no prompt, so it has no parameters`,
        ["params", stage],
      );
    if (!isObject(values)) continue;
    for (const [param, value] of Object.entries(values))
      setParam(leaf, stage, param, value, stages.ref);
  }
}

/** `staffing.<stage>: <worker>` (`foreman` for the import's root): replaces a stage's worker. */
export function applyStaffing(
  staffing: JsonObject,
  graph: JsonObject,
  stages: ImportStages,
): void {
  for (const [stage, worker] of Object.entries(staffing)) {
    if (!isString(worker)) continue;
    if (stage === "foreman") {
      graph["worker"] = worker;
      continue;
    }
    const target = stages.byName.get(stage);
    if (!target) throw unknownStage(stages, "staffing", stage);
    target["worker"] = worker;
  }
}

/** `gateOverrides.<stage>`: patch, remove (`null`) or add gates. */
function applyGateOverrides(
  stage: JsonObject,
  stageName: string,
  overrides: JsonObject,
  ref: string,
): void {
  const gates: JsonObject = isObject(stage["gates"]) ? stage["gates"] : {};
  for (const [gate, patch] of Object.entries(overrides)) {
    const at = ["gateOverrides", stageName, gate];
    const existing = gates[gate];
    if (patch === null) {
      if (!isObject(existing))
        throw new ResolveError(
          "extends/unknown-gate",
          `stage ${JSON.stringify(stageName)} of ${ref} has no gate ${JSON.stringify(gate)} to remove`,
          at,
        );
      delete gates[gate];
      continue;
    }
    if (!isObject(patch)) continue;
    let target: JsonObject;
    if (isObject(existing)) {
      target = existing;
    } else {
      if (!isString(patch["prompt"]) || !isString(patch["outputs"])) {
        throw new ResolveError(
          "extends/invalid-gate-override",
          `stage ${JSON.stringify(stageName)} of ${ref} has no gate ${JSON.stringify(gate)}; to add one, supply both \`prompt\` and \`outputs\``,
          at,
        );
      }
      target = {};
      gates[gate] = target;
    }
    if ("when" in patch) {
      if (isString(patch["when"]) && patch["when"].trim() !== "")
        target["when"] = patch["when"];
      else delete target["when"];
    }
    if (isString(patch["prompt"])) target["prompt"] = patch["prompt"];
    if (isString(patch["outputs"])) target["outputs"] = patch["outputs"];
  }
  if (Object.keys(gates).length > 0) stage["gates"] = gates;
  else delete stage["gates"];
}

/** `gateOverrides` of one import, stage by stage. */
export function applyAllGateOverrides(
  overrides: JsonObject,
  stages: ImportStages,
): void {
  for (const [stage, gates] of Object.entries(overrides)) {
    const target = stages.byName.get(stage);
    if (!target) throw unknownStage(stages, "gateOverrides", stage);
    if (isObject(gates)) applyGateOverrides(target, stage, gates, stages.ref);
  }
}
