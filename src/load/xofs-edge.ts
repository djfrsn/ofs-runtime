/**
 * Checks of `x-ofs.when` on an edge: the condition on a stage's output, or on the answer a
 * person gave at one of its gates, that the runtime follows with no model call
 * (docs/execution.md, docs/validation.md). The shape is in the extension schema; the keys and the
 * values are checked here, so each mistake has its own code. The checks a gate condition needs
 * against the expanded graph are in `xofs-edge-gate.ts`.
 */
import type {
  DELIVERED_NOTHING,
  DELIVERED_OUTPUT,
} from "../deliver/outputs.js";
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
import {
  checkGateConditions,
  comparedValues,
  KEY,
  whenOf,
  type EdgeList,
} from "./xofs-edge-gate.js";
import { refuseFinally } from "./xofs-finally.js";

const UNCHANGED = "workUnchanged";
/** The runtime's words, held to them by type: `ofs validate` loads no module of a delivery. */
const DELIVERED: typeof DELIVERED_OUTPUT = "delivered";
const NOTHING: typeof DELIVERED_NOTHING = "nothing";
const WHEN_KEYS = ["output", "gate", "of", "equals", "in", UNCHANGED];

/** A JSON scalar: a string, a number, a boolean or null, never a list or a mapping. */
function isScalar(value: Json): boolean {
  return !isObject(value) && !Array.isArray(value);
}

/** Keys the condition does not know, what it reads, and the value it compares against. */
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
  const hasOutput = when["output"] !== undefined;
  const hasGate = when["gate"] !== undefined;
  if (hasOutput === hasGate) {
    out.push(
      diag(
        "x-ofs/when-gate-or-output",
        `x-ofs.when reads an output key or a gate; this one ${hasOutput ? "reads both" : "reads neither"}`,
        { file, pointer: at },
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

/** Why `workUnchanged` cannot be used as this condition writes it; undefined when it can. */
function unchangedMisuse(when: JsonObject): string | undefined {
  if (when[UNCHANGED] !== true)
    return `takes true and nothing else, not ${JSON.stringify(when[UNCHANGED])}; leave it out for a condition that does not ask it`;
  if (when["gate"] !== undefined || when["output"] === undefined)
    return "stands beside an output, the one whose value is given again, and never beside a gate";
  if (when["of"] !== undefined)
    return "takes no `of`: it is about the stage the edge leaves, and an edge of start leaves none";
  return undefined;
}

/** Whether every value `when` compares is one that `earlier`, a condition without the key, takes. */
function takesAll(earlier: JsonObject, when: JsonObject): boolean {
  if (earlier["output"] !== when["output"]) return false;
  if (earlier["of"] !== undefined || earlier[UNCHANGED] !== undefined)
    return false;
  const taken = comparedValues(earlier);
  const values = comparedValues(when);
  return values.length > 0 && values.every((value) => taken.includes(value));
}

/**
 * The edges of one list whose condition holds `workUnchanged`: what it may stand beside, and that
 * no edge before it takes every value it is about, which would leave the edge never followed.
 */
function checkWorkUnchanged(
  edges: readonly Json[],
  file: string,
  at: string,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const before: JsonObject[] = [];
  edges.forEach((edge, i) => {
    const when = isObject(edge) ? whenOf(edge) : undefined;
    if (when === undefined || !isObject(edge)) return;
    const covered = before.some((earlier) => takesAll(earlier, when));
    before.push(when);
    if (when[UNCHANGED] === undefined) return;
    const problem =
      unchangedMisuse(when) ??
      (covered
        ? "is never reached: an edge before it takes the same value whether the work changed or not, so put this edge first"
        : undefined);
    if (problem === undefined) return;
    const target = isString(edge["stage"]) ? edge["stage"] : `number ${i + 1}`;
    out.push(
      diag(
        "x-ofs/when-work-unchanged",
        `the edge to ${JSON.stringify(target)}: x-ofs.when.${UNCHANGED} ${problem}`,
        { file, pointer: pointer(at, i, KEY, "when", UNCHANGED) },
      ),
    );
  });
  return out;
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
  out.push(...checkWorkUnchanged(edges, file, at));
  // The last edge of a conditional list may carry no condition: it is the one the runtime takes
  // when none of the others held (322). Any earlier edge without one would be unreachable
  // for the runtime and would leave the list half followed by the foreman.
  const stray = sentenced.filter(
    (i) => !conditional.has(i) && i !== edges.length - 1,
  );
  if (conditional.size > 0 && stray.length > 0) {
    out.push(
      diag(
        "x-ofs/when-mixed-list",
        "in one edge list every edge with a `when` carries an x-ofs.when, except at most the last one, which the runtime takes when no condition held: a mixed list would be followed half by the runtime and half by the foreman",
        { file, pointer: pointer(at, stray[0] ?? 0) },
      ),
    );
  }
  return out;
}

/**
 * On the expanded graph: an edge's `x-ofs.when.of` names a stage of the scope the edge is in, and
 * an edge of a scope's `start` names one, because there is no stage it leaves; and the checks a
 * condition on a gate's answer needs (`xofs-edge-gate.ts`).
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
  const lists: EdgeList[] = [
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
    out.push(...checkListStage(list, scope, file));
    out.push(...checkDelivered(list, scope, file));
    out.push(...checkGateConditions(list, scope, file));
  }
  return out;
}

/**
 * A condition on what a delivering stage delivered: the runtime writes `delivered` there itself,
 * with one value (docs/delivery.md, "Nothing to deliver"), so a comparison with another never holds.
 */
function checkDelivered(
  list: EdgeList,
  scope: Scope,
  file: string,
): Diagnostic[] {
  return list.edges.flatMap((edge, i) => {
    const when = whenOf(edge.ext);
    if (when?.["output"] !== DELIVERED) return [];
    const of = isString(when["of"]) ? when["of"] : list.from;
    const x = of === undefined ? undefined : scope.stages[of]?.ext[KEY];
    if (!isObject(x) || x["deliver"] === undefined) return [];
    const wrong = comparedValues(when).filter((v) => v !== NOTHING);
    if (wrong.length === 0) return [];
    return [
      diag(
        "x-ofs/when-delivered",
        `the edge to ${JSON.stringify(edge.to)}: x-ofs.when compares the output ${DELIVERED} of stage ${JSON.stringify(of)} with ${wrong.map((v) => JSON.stringify(v)).join(", ")}; a stage that delivers has ${JSON.stringify(NOTHING)} there when there was nothing to deliver, and no such output otherwise`,
        { file, pointer: pointer(list.at, i, KEY, "when") },
      ),
    ];
  });
}

/** The stage each condition of the list reads is a stage of the scope the list is in. */
function checkListStage(
  list: EdgeList,
  scope: Scope,
  file: string,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  list.edges.forEach((edge, i) => {
    const when = whenOf(edge.ext);
    if (when === undefined) return;
    const of = isString(when["of"]) ? when["of"] : list.from;
    if (of !== undefined && scope.stages[of] !== undefined) return;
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
  return out;
}
