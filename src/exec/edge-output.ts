/**
 * Edges decided by a stage's output or by a gate's answer (`x-ofs.when` on an edge): the runtime
 * follows the list itself, with no model call. See docs/execution.md.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Edge, Json, Stage } from "../model/types.js";
import type { StageOutputs } from "./command-stage.js";
import { edgeCondition, type EdgeCondition } from "./edge-when.js";
import type { GateChoices } from "./edge-gate.js";
import { MAX_LOGGED_VALUE, type EdgeConditionPayload } from "./events.js";

/** A JSON object, decoded at the boundary: a stage's outputs are read by key. */
const JsonObjectSchema = z.record(z.string(), z.json());

/** The edge the conditions chose, or why none of them could be followed. */
export type OutputChoice =
  | {
      /** 1-based position in the edge list, as `edge.chosen.choice` holds it. */
      choice: number;
      /** The condition that held; absent for the edge that carries none. */
      condition?: EdgeConditionPayload;
      /** Why this edge, for the event: only set for the edge without a condition. */
      reason?: string;
    }
  | { failed: string };

/** The value a condition read, and the text of it for a message. */
interface Seen {
  value: Json | undefined;
  text: string;
}

function seen(value: Json | undefined): Seen {
  return { value, text: value === undefined ? "none" : JSON.stringify(value) };
}

/**
 * What the condition names: the output of the stage it names, or the choice of the last answer
 * to its gate in this visit of that stage.
 */
function read(
  condition: EdgeCondition,
  from: string,
  outputs: StageOutputs,
  gates: GateChoices,
): Seen {
  const stage = condition.of ?? from;
  if (condition.gate !== undefined)
    return seen(gates.get(stage)?.get(condition.gate));
  const output = condition.output;
  const held = JsonObjectSchema.safeParse(outputs[stage]?.outputs);
  return seen(held.success ? held.data[output] : undefined);
}

/** Whether the value the stage holds satisfies the condition (strict, no conversion). */
function holds(condition: EdgeCondition, value: Json | undefined): boolean {
  if (value === undefined) return false;
  if (condition.in !== undefined) return condition.in.includes(value);
  return condition.equals === value;
}

/** The condition as the event holds it: a long value by digest and length. */
function payload(
  condition: EdgeCondition,
  from: string,
  value: Seen,
): EdgeConditionPayload {
  const out: EdgeConditionPayload = { of: condition.of ?? from };
  if (condition.gate !== undefined) out.gate = condition.gate;
  else out.output = condition.output;
  if (value.text.length > MAX_LOGGED_VALUE) {
    out.digest = createHash("sha256").update(value.text).digest("hex");
    out.length = value.text.length;
    return out;
  }
  if (value.value !== undefined) out.value = value.value;
  return out;
}

/** What one condition wanted, for the message of a list where none held. */
function wanted(condition: EdgeCondition, from: string, value: Seen): string {
  const of = condition.of ?? from;
  const expected =
    condition.in !== undefined
      ? `in ${JSON.stringify(condition.in)}`
      : `equals ${JSON.stringify(condition.equals)}`;
  const subject =
    condition.gate !== undefined
      ? `gate ${condition.gate} of ${of}`
      : `${of}.${condition.output}`;
  return `${subject} ${expected} (saw ${value.text})`;
}

/**
 * Follows an edge list whose edges carry conditions: the first edge in order whose condition
 * holds, else the edge without a condition, else nothing (the task fails with every condition
 * and the value it saw).
 */
export function chooseByCondition(
  edges: readonly Edge[],
  from: string,
  outputs: StageOutputs,
  gates: GateChoices,
): OutputChoice {
  const unconditional: number[] = [];
  const missed: string[] = [];
  for (const [index, edge] of edges.entries()) {
    const condition = edgeCondition(edge);
    if (condition === undefined) {
      unconditional.push(index + 1);
      continue;
    }
    const value = read(condition, from, outputs, gates);
    if (holds(condition, value.value))
      return { choice: index + 1, condition: payload(condition, from, value) };
    missed.push(wanted(condition, from, value));
  }
  const fallback = unconditional[0];
  if (fallback !== undefined) {
    return {
      choice: fallback,
      reason: "no condition held; this edge carries none",
    };
  }
  return {
    failed: `no edge after ${from} could be followed: ${missed.join("; ")}`,
  };
}

/** Where the runtime goes after `stage` by itself; undefined when a worker has to choose. */
export function decidedTarget(
  stage: Stage,
  outputs: StageOutputs,
  gates: GateChoices,
): string | undefined {
  if (stage.to.every((edge) => edgeCondition(edge) === undefined))
    return stage.to.length === 1 ? stage.to[0]?.to : undefined;
  const picked = chooseByCondition(stage.to, stage.name, outputs, gates);
  return "failed" in picked ? undefined : stage.to[picked.choice - 1]?.to;
}
