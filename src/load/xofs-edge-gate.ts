/**
 * The checks an edge condition on a gate's answer needs against the expanded graph
 * (`x-ofs.when: { gate }`, docs/execution.md, docs/validation.md): the stage declares the gate,
 * the value compared is one of the answers the gate declares, and a list that decides on a gate
 * covers every answer it declares or carries an edge without a condition.
 */
import type {
  Diagnostic,
  Edge,
  Gate,
  Json,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";

export const KEY = "x-ofs";

/** One `to` or `start.to` list of the expanded graph, and where it is. */
export interface EdgeList {
  edges: readonly Edge[];
  /** JSON pointer of the list itself. */
  at: string;
  /** The stage the edges leave; absent for a scope's `start`. */
  from?: string;
}

/** `x-ofs.when` of an edge, read from the object that holds its `x-ofs` key. */
export function whenOf(ext: JsonObject): JsonObject | undefined {
  const x = ext[KEY];
  if (!isObject(x)) return undefined;
  const when = x["when"];
  return isObject(when) ? when : undefined;
}

/** The answers a gate declares (`x-ofs.answers`), or undefined when it declares none. */
function declaredAnswers(gate: Gate): string[] | undefined {
  const x = gate.ext[KEY];
  if (!isObject(x)) return undefined;
  const answers = x["answers"];
  if (!Array.isArray(answers) || !answers.every(isString)) return undefined;
  return answers.length > 0 ? answers : undefined;
}

/** One list of answers in a gate's `x-ofs`, as written; empty when it has none. */
function listed(gate: Gate, key: "rework" | "cancel"): Json[] {
  const x = gate.ext[KEY];
  const list = isObject(x) ? x[key] : undefined;
  return Array.isArray(list) ? list : [];
}

/** The values one condition compares against, as written. */
export function comparedValues(when: JsonObject): Json[] {
  const list = when["in"];
  if (Array.isArray(list)) return list;
  const equals = when["equals"];
  return equals === undefined ? [] : [equals];
}

/** One gate condition of a list: the gate it reads, where it is, and what it compares. */
interface GateRead {
  /** The stage whose gate is read (`of`, else the stage the edges leave). */
  of: string;
  gate: string;
  /** Index of the edge in the list. */
  index: number;
  values: Json[];
}

/** The gate conditions of the list, in order; an `of` that names no stage is left to `when-unknown-stage`. */
function gateReads(list: EdgeList, stages: Record<string, Stage>): GateRead[] {
  const reads: GateRead[] = [];
  list.edges.forEach((edge, index) => {
    const when = whenOf(edge.ext);
    if (when === undefined) return;
    const gate = when["gate"];
    if (!isString(gate) || gate === "") return;
    const of = isString(when["of"]) ? when["of"] : list.from;
    if (of === undefined || stages[of] === undefined) return;
    reads.push({ of, gate, index, values: comparedValues(when) });
  });
  return reads;
}

/** Whether the stage declares the gate, and the answers it declares. */
function gateOf(stage: Stage, name: string): Gate | undefined {
  return stage.gates.find((g) => g.name === name);
}

/** The gate a condition names exists on the stage, and the values it compares are its answers. */
function checkRead(
  read: GateRead,
  stage: Stage,
  list: EdgeList,
  file: string,
): Diagnostic[] {
  const where = pointer(list.at, read.index, KEY, "when");
  const gate = gateOf(stage, read.gate);
  if (!gate) {
    return [
      diag(
        "x-ofs/when-unknown-gate",
        `x-ofs.when.gate names ${JSON.stringify(read.gate)}, which stage ${JSON.stringify(stage.name)} does not declare`,
        { file, pointer: pointer(where, "gate") },
      ),
    ];
  }
  const answers = declaredAnswers(gate);
  if (answers === undefined) return [];
  const unknown = read.values.filter(
    (v) => !(isString(v) && answers.includes(v)),
  );
  return unknown.map((value) =>
    diag(
      "x-ofs/when-unknown-answer",
      `x-ofs.when compares gate ${JSON.stringify(read.gate)} against ${JSON.stringify(value)}, which is not one of its answers (${answers.join(", ")})`,
      { file, pointer: where },
    ),
  );
}

/**
 * Every answer of a gate the list decides on is covered by a condition, unless the list carries
 * an edge without one (which is taken when no condition held, a gate that did not open included).
 */
function checkCoverage(
  reads: readonly GateRead[],
  stages: Record<string, Stage>,
  list: EdgeList,
  file: string,
): Diagnostic[] {
  if (list.edges.some((edge) => whenOf(edge.ext) === undefined)) return [];
  const covered = new Map<string, { first: GateRead; values: Set<Json> }>();
  for (const read of reads) {
    const group = covered.get(`${read.of}/${read.gate}`) ?? {
      first: read,
      values: new Set<Json>(),
    };
    for (const value of read.values) group.values.add(value);
    covered.set(`${read.of}/${read.gate}`, group);
  }
  const out: Diagnostic[] = [];
  for (const { first, values } of covered.values()) {
    const stage = stages[first.of];
    const gate = stage ? gateOf(stage, first.gate) : undefined;
    const answers = gate ? declaredAnswers(gate) : undefined;
    if (gate === undefined || answers === undefined) continue;
    // An answer that cancels the task follows no edge.
    for (const answer of listed(gate, "cancel")) values.add(answer);
    const missing = answers.filter((answer) => !values.has(answer));
    if (missing.length === 0) continue;
    out.push(
      diag(
        "x-ofs/when-answers-uncovered",
        `the edges after ${JSON.stringify(first.of)} decide on gate ${JSON.stringify(first.gate)} but no condition covers ${JSON.stringify(missing)}, and no edge of the list carries no condition: the task would fail on that answer`,
        { file, pointer: pointer(list.at, first.index, KEY, "when") },
      ),
    );
  }
  return out;
}

/** Each entry of the gate's `x-ofs.cancel` is one of its answers, and none is in `x-ofs.rework`. */
function checkCancel(gate: Gate, where: string, file: string): Diagnostic[] {
  const rework = listed(gate, "rework");
  const answers = declaredAnswers(gate) ?? [];
  return listed(gate, "cancel").flatMap((answer) => {
    const known = isString(answer) && answers.includes(answer);
    if (known && !rework.includes(answer)) return [];
    const why = known
      ? "which its x-ofs.rework sends back to work"
      : `which is not one of its answers (${answers.length === 0 ? "it declares none in x-ofs.answers" : answers.join(", ")})`;
    return diag(
      "gate/cancel-answer",
      `gate ${JSON.stringify(gate.name)} declares ${JSON.stringify(answer)} as an answer that cancels the task (x-ofs.cancel), ${why}`,
      { file, pointer: pointer(where, KEY, "cancel") },
    );
  });
}

/**
 * The checks of a stage's gates themselves: a gate opens either by `when` or by `x-ofs.openIf`,
 * and the answers it declares as sending the task back to work (`x-ofs.rework`) or as cancelling it
 * (`x-ofs.cancel`) are answers it declares at all, and none is both.
 */
export function checkGates(
  stage: Stage,
  at: string,
  file: string,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const gate of stage.gates) {
    const xofs = gate.ext[KEY];
    if (!isObject(xofs)) continue;
    const where = pointer(at, "gates", gate.name);
    if (gate.when !== undefined && xofs["openIf"] !== undefined)
      out.push(
        diag(
          "gate/openif-with-when",
          `gate ${JSON.stringify(gate.name)} opens either by \`when\` or by \`x-ofs.openIf\`, not both`,
          { file, pointer: where },
        ),
      );
    out.push(...checkCancel(gate, where, file));
    const answers = declaredAnswers(gate) ?? [];
    for (const answer of listed(gate, "rework")) {
      if (isString(answer) && answers.includes(answer)) continue;
      out.push(
        diag(
          "gate/rework-unknown-answer",
          `gate ${JSON.stringify(gate.name)} declares ${JSON.stringify(answer)} as an answer that sends the task back to work (x-ofs.rework), which is not one of its answers (${answers.length === 0 ? "it declares none in x-ofs.answers" : answers.join(", ")})`,
          { file, pointer: pointer(where, KEY, "rework") },
        ),
      );
    }
  }
  return out;
}

/** Every check of the gate conditions of one edge list. */
export function checkGateConditions(
  list: EdgeList,
  scope: Scope,
  file: string,
): Diagnostic[] {
  const reads = gateReads(list, scope.stages);
  if (reads.length === 0) return [];
  const out: Diagnostic[] = [];
  for (const read of reads) {
    const stage = scope.stages[read.of];
    if (stage) out.push(...checkRead(read, stage, list, file));
  }
  return [...out, ...checkCoverage(reads, scope.stages, list, file)];
}
