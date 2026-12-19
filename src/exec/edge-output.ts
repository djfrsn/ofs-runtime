/**
 * Edges decided by a stage's output (`x-ofs.when` on an edge): the runtime follows the list
 * itself, with no model call. See docs/execution.md.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import type { Edge, Json } from "../model/types.js";
import type { StageOutputs } from "./command-stage.js";
import { edgeCondition, type EdgeCondition } from "./config.js";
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

/** The output the condition names, from the latest outputs of the stage it names. */
function read(
  condition: EdgeCondition,
  from: string,
  outputs: StageOutputs,
): Seen {
  const stage = condition.of ?? from;
  const held = JsonObjectSchema.safeParse(outputs[stage]?.outputs);
  const value = held.success ? held.data[condition.output] : undefined;
  return { value, text: value === undefined ? "none" : JSON.stringify(value) };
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
  seen: Seen,
): EdgeConditionPayload {
  const out: EdgeConditionPayload = {
    output: condition.output,
    of: condition.of ?? from,
  };
  if (seen.text.length > MAX_LOGGED_VALUE) {
    out.digest = createHash("sha256").update(seen.text).digest("hex");
    out.length = seen.text.length;
    return out;
  }
  if (seen.value !== undefined) out.value = seen.value;
  return out;
}

/** What one condition wanted, for the message of a list where none held. */
function wanted(condition: EdgeCondition, from: string, seen: Seen): string {
  const of = condition.of ?? from;
  const expected =
    condition.in !== undefined
      ? `in ${JSON.stringify(condition.in)}`
      : `equals ${JSON.stringify(condition.equals)}`;
  return `${of}.${condition.output} ${expected} (saw ${seen.text})`;
}

/**
 * Follows an edge list whose edges carry conditions: the first edge in order whose condition
 * holds, else the edge without a condition, else nothing (the task fails with every condition
 * and the value it saw).
 */
export function chooseByOutput(
  edges: readonly Edge[],
  from: string,
  outputs: StageOutputs,
): OutputChoice {
  const unconditional: number[] = [];
  const missed: string[] = [];
  for (const [index, edge] of edges.entries()) {
    const condition = edgeCondition(edge);
    if (condition === undefined) {
      unconditional.push(index + 1);
      continue;
    }
    const seen = read(condition, from, outputs);
    if (holds(condition, seen.value))
      return { choice: index + 1, condition: payload(condition, from, seen) };
    missed.push(wanted(condition, from, seen));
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
