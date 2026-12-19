/**
 * Checks of `x-ofs.when` on an edge: the condition on a stage's output that the runtime follows
 * with no model call (docs/execution.md, docs/validation.md). The shape is in the extension
 * schema; the keys and the values are checked here, so each mistake has its own code.
 */
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  JsonObject,
  Scope,
} from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";
import { validateXOfs } from "./schemas.js";
import { refuseFinally } from "./xofs-finally.js";

const KEY = "x-ofs";
const WHEN_KEYS = ["output", "of", "equals", "in"];

/** A JSON scalar: a string, a number, a boolean or null, never a list or a mapping. */
function isScalar(value: Json): boolean {
  return !isObject(value) && !Array.isArray(value);
}

/** `x-ofs.when` of one raw edge item, when it has one. */
function whenOf(edge: JsonObject): JsonObject | undefined {
  const x = edge[KEY];
  if (!isObject(x)) return undefined;
  const when = x["when"];
  return isObject(when) ? when : undefined;
}

/** Keys the condition does not know, and the value it compares against. */
function checkWhenKeys(
  when: JsonObject,
  file: string,
  at: string,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const key of Object.keys(when)) {
    if (WHEN_KEYS.includes(key)) continue;
    out.push(
      diag(
        "x-ofs/when-unknown-key",
        `unknown key ${JSON.stringify(key)} under x-ofs.when; it takes ${WHEN_KEYS.join(", ")}`,
        { file, pointer: pointer(at, key) },
      ),
    );
  }
  const hasEquals = when["equals"] !== undefined;
  const hasIn = when["in"] !== undefined;
  if (hasEquals === hasIn) {
    return [
      ...out,
      diag(
        "x-ofs/when-one-of-equals-in",
        `x-ofs.when takes exactly one of equals and in; this one ${hasEquals ? "takes both" : "takes neither"}`,
        { file, pointer: at },
      ),
    ];
  }
  return [...out, ...checkWhenValue(when, file, at)];
}

/** `equals` is a scalar; `in` is a non-empty list of scalars. */
function checkWhenValue(
  when: JsonObject,
  file: string,
  at: string,
): Diagnostic[] {
  const equals = when["equals"];
  if (equals !== undefined) {
    return isScalar(equals)
      ? []
      : [
          diag(
            "x-ofs/when-invalid-value",
            "x-ofs.when.equals compares against a JSON scalar (a string, a number, a boolean or null)",
            { file, pointer: pointer(at, "equals") },
          ),
        ];
  }
  const list = when["in"];
  if (Array.isArray(list) && list.length > 0 && list.every(isScalar)) return [];
  return [
    diag(
      "x-ofs/when-invalid-value",
      "x-ofs.when.in is a non-empty list of JSON scalars (strings, numbers, booleans or null)",
      { file, pointer: pointer(at, "in") },
    ),
  ];
}

/** What one edge of a list was found to be. */
interface EdgeCheck {
  diagnostics: Diagnostic[];
  /** Whether the edge carries a condition of its own (`x-ofs.when`). */
  conditional: boolean;
}

/** One edge item: its `x-ofs` shape, its condition, and the sentence beside it. */
function checkEdge(edge: JsonObject, file: string, at: string): EdgeCheck {
  const value = edge[KEY];
  if (value === undefined) return { diagnostics: [], conditional: false };
  const xAt = pointer(at, KEY);
  const problems = validateXOfs("edge", value, file, xAt);
  // `finally` on an edge is an unknown key to the schema too; its own diagnostic says where the
  // steps belong, so it is reported beside the schema's (as for a stage, a gate or the factory).
  const misplaced = refuseFinally(value, "an edge", file, xAt);
  if (problems.length > 0) {
    return {
      diagnostics: [...problems, ...misplaced],
      conditional: isObject(value) && value["when"] !== undefined,
    };
  }
  const when = whenOf(edge);
  if (when === undefined) return { diagnostics: misplaced, conditional: false };
  const diagnostics = [
    ...misplaced,
    ...checkWhenKeys(when, file, pointer(xAt, "when")),
  ];
  if (!isString(edge["when"]) || edge["when"].trim() === "") {
    diagnostics.push(
      diag(
        "x-ofs/when-without-sentence",
        "an edge with x-ofs.when needs a `when` sentence beside it: it says in words what the condition means, and other tools read it",
        { file, pointer: at },
      ),
    );
  }
  return { diagnostics, conditional: true };
}

/**
 * One `to` or `start.to` list: each edge's condition, and that the list is not mixed. `at`
 * points at the list; a scalar `to` carries no `x-ofs` and is skipped.
 */
export function checkEdgeList(
  edges: Json | undefined,
  file: string,
  at: string,
): Diagnostic[] {
  if (!Array.isArray(edges)) return [];
  const out: Diagnostic[] = [];
  const sentenced: number[] = [];
  const conditional = new Set<number>();
  edges.forEach((edge, i) => {
    if (!isObject(edge)) return;
    if (isString(edge["when"]) && edge["when"].trim() !== "") sentenced.push(i);
    const checked = checkEdge(edge, file, pointer(at, i));
    out.push(...checked.diagnostics);
    if (checked.conditional) conditional.add(i);
  });
  const plain = sentenced.filter((i) => !conditional.has(i));
  if (
    conditional.size > 0 &&
    plain.length > 0 &&
    plain.length < sentenced.length
  ) {
    const first = plain[0] ?? 0;
    out.push(
      diag(
        "x-ofs/when-mixed-list",
        "in one edge list either every edge with a `when` carries an x-ofs.when or none does: a mixed list would be followed half by the runtime and half by the foreman",
        { file, pointer: pointer(at, first) },
      ),
    );
  }
  return out;
}

/**
 * On the expanded graph: an edge's `x-ofs.when.of` names a stage of the scope the edge is in,
 * and an edge of a scope's `start` names one, because there is no stage it leaves.
 */
export function checkEdgeConditions(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  if (!effective.blueprint) return [];
  return checkEdgeScopes(effective.blueprint.root, "/blueprint", file);
}

function checkEdgeScopes(scope: Scope, at: string, file: string): Diagnostic[] {
  const out: Diagnostic[] = [];
  const names = new Set(Object.keys(scope.stages));
  const lists: Array<{ edges: Scope["start"]; at: string; from?: string }> = [
    { edges: scope.start, at: pointer(at, "start", "to") },
  ];
  for (const stage of Object.values(scope.stages)) {
    const stageAt = pointer(at, "stages", stage.name);
    lists.push({
      edges: stage.to,
      at: pointer(stageAt, "to"),
      from: stage.name,
    });
    if (stage.kind === "scope")
      out.push(...checkEdgeScopes(stage.scope, stageAt, file));
  }
  for (const list of lists) {
    list.edges.forEach((edge, i) => {
      const x = edge.ext[KEY];
      const when = isObject(x) && isObject(x["when"]) ? x["when"] : undefined;
      if (when === undefined) return;
      const of = isString(when["of"]) ? when["of"] : list.from;
      if (of !== undefined && names.has(of)) return;
      out.push(
        diag(
          "x-ofs/when-unknown-stage",
          of === undefined
            ? `an edge of start must name the stage its condition reads (x-ofs.when.of), because it leaves no stage`
            : `x-ofs.when.of names ${JSON.stringify(of)}, which is not a stage of scope ${JSON.stringify(scope.name)}`,
          { file, pointer: pointer(list.at, i, KEY, "when", "of") },
        ),
      );
    });
  }
  return out;
}
