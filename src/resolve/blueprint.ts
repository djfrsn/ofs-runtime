/**
 * Normalises a raw, schema-valid blueprint graph into `Scope` / `Stage` / `Edge` / `Gate`.
 * Reusable for imported graphs: the caller supplies how `prompt: { file }` is read.
 */
import type {
  Edge,
  Gate,
  Json,
  JsonObject,
  LeafStage,
  Scope,
  Stage,
} from "../model/types.js";
import { extensionFields, isObject, isString, pointer } from "../load/json.js";
import { reviewRulesPath } from "../review/rules.js";

export interface NormaliseContext {
  /** Reads `prompt: { file }` text, reporting its own diagnostics; `undefined` on failure. */
  readPromptFile(path: string, pointer: string): string | undefined;
  /** Reads and checks the file `x-ofs.review.rules` names, the same way. */
  readReviewRules(path: string, pointer: string): string | undefined;
}

/** A scalar `to` is one unconditional edge; a list keeps order, `when` and `x-*` fields. */
function normaliseEdges(raw: Json | undefined): Edge[] {
  if (isString(raw)) return [{ to: raw, ext: {} }];
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObject).map((item) => {
    const edge: Edge = {
      to: String(item["stage"]),
      ext: extensionFields(item),
    };
    if (isString(item["when"])) edge.when = item["when"];
    return edge;
  });
}

function normaliseGates(raw: Json | undefined): Gate[] {
  if (!isObject(raw)) return [];
  return Object.entries(raw)
    .filter((entry): entry is [string, JsonObject] => isObject(entry[1]))
    .map(([name, g]) => {
      const gate: Gate = {
        name,
        prompt: String(g["prompt"]),
        outputs: String(g["outputs"]),
        ext: extensionFields(g),
      };
      if (isString(g["when"])) gate.when = g["when"];
      return gate;
    });
}

function normaliseStage(
  name: string,
  raw: JsonObject,
  at: string,
  ctx: NormaliseContext,
): Stage {
  if (raw["extends"] !== undefined) {
    throw new Error(
      `stage ${name} is an imported scope; expand shared blueprints before normalising`,
    );
  }
  /** The fields every kind of stage has. */
  const base: Omit<LeafStage, "kind" | "prompt"> = {
    name,
    worker: String(raw["worker"]),
    gates: normaliseGates(raw["gates"]),
    to: normaliseEdges(raw["to"]),
    ext: extensionFields(raw),
  };
  if (isString(raw["displayName"])) base.displayName = raw["displayName"];
  if (isString(raw["description"])) base.description = raw["description"];
  if (isString(raw["inputs"])) base.inputs = raw["inputs"];
  if (isString(raw["outputs"])) base.outputs = raw["outputs"];
  if (isObject(raw["stages"])) {
    return {
      ...base,
      kind: "scope",
      scope: normaliseScope(name, raw, at, ctx),
    };
  }
  let prompt = "";
  if (isString(raw["prompt"])) {
    prompt = raw["prompt"];
  } else if (isObject(raw["prompt"]) && isString(raw["prompt"]["file"])) {
    prompt =
      ctx.readPromptFile(
        raw["prompt"]["file"],
        pointer(at, "prompt", "file"),
      ) ?? "";
  }
  const leaf: LeafStage = { ...base, kind: "leaf", prompt };
  const path = reviewRulesPath(base.ext);
  const rules =
    path && ctx.readReviewRules(path, pointer(at, "x-ofs", "review", "rules"));
  if (rules) leaf.reviewRules = rules;
  return leaf;
}

/**
 * Normalises one scope object (the blueprint root or a nested-scope stage).
 * `scopePointer` is the pointer of that object inside its document.
 */
export function normaliseScope(
  name: string,
  raw: JsonObject,
  scopePointer: string,
  ctx: NormaliseContext,
): Scope {
  const stages: Record<string, Stage> = {};
  if (isObject(raw["stages"])) {
    for (const [stageName, stage] of Object.entries(raw["stages"])) {
      if (isObject(stage))
        stages[stageName] = normaliseStage(
          stageName,
          stage,
          pointer(scopePointer, "stages", stageName),
          ctx,
        );
    }
  }
  const start = isObject(raw["start"])
    ? normaliseEdges(raw["start"]["to"])
    : [];
  return { name, worker: String(raw["worker"]), start, stages };
}
