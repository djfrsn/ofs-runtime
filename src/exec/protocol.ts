import { z } from "zod";
import type { Json, JsonObject } from "../model/types.js";

/**
 * The agent turn protocol: an agent ends its turn with a fenced `ofs-result` JSON block.
 * The runtime reads the last such block and ignores everything else in the message.
 */

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const BLOCK = /(^|\n)[ \t]*```ofs-result[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g;

/** The fields of an `ofs-result` block, and of a stage's outputs: a JSON object. */
const ResultObject = z.record(z.string(), z.json());
const GateName = z.string().min(1);
const Question = z.string().refine((text) => text.trim() !== "");
const Reason = z.string();

export function lastResultBlock(text: string): Parsed<Json> {
  let body: string | undefined;
  for (const match of text.matchAll(BLOCK)) body = match[2];
  if (body === undefined)
    return {
      ok: false,
      error: "no ofs-result block found at the end of the reply",
    };
  try {
    return { ok: true, value: z.json().parse(JSON.parse(body)) };
  } catch (error) {
    return {
      ok: false,
      error: `the ofs-result block is not valid JSON (${error instanceof Error ? error.message : String(error)})`,
    };
  }
}

/** The last `ofs-result` block's fields, or why the reply has none. */
function resultFields(text: string): Parsed<JsonObject> {
  const block = lastResultBlock(text);
  if (!block.ok) return block;
  const fields = ResultObject.safeParse(block.value);
  if (!fields.success)
    return { ok: false, error: "the ofs-result block must be a JSON object" };
  return { ok: true, value: fields.data };
}

export type StageReply =
  | { status: "done"; outputs: JsonObject }
  | { status: "needs_gate"; gate: string; question: string };

/** Parses a stage turn's result. Gate names are checked by the executor, not here. */
export function parseStageReply(text: string): Parsed<StageReply> {
  const fields = resultFields(text);
  if (!fields.ok) return fields;
  const v = fields.value;
  if (v["status"] === "done") {
    const outputs = ResultObject.safeParse(v["outputs"] ?? {});
    if (!outputs.success)
      return { ok: false, error: '"outputs" must be a JSON object' };
    return { ok: true, value: { status: "done", outputs: outputs.data } };
  }
  if (v["status"] === "needs_gate") {
    const gate = GateName.safeParse(v["gate"]);
    if (!gate.success)
      return { ok: false, error: '"needs_gate" requires a "gate" name' };
    const question = Question.safeParse(v["question"]);
    if (!question.success) {
      return { ok: false, error: '"needs_gate" requires a "question"' };
    }
    return {
      ok: true,
      value: { status: "needs_gate", gate: gate.data, question: question.data },
    };
  }
  return { ok: false, error: '"status" must be "done" or "needs_gate"' };
}

/** The edge a scope worker chose (1-based) and why. */
interface EdgeChoice {
  index: number;
  reason?: string;
}

/** Parses an edge turn. `count` is the number of listed edges; the answer is 1-based. */
export function parseEdgeReply(
  text: string,
  count: number,
): Parsed<EdgeChoice> {
  const fields = resultFields(text);
  if (!fields.ok) return fields;
  const v = fields.value;
  const edge = z.number().int().min(1).max(count).safeParse(v["edge"]);
  if (!edge.success) {
    return {
      ok: false,
      error: `"edge" must be a whole number from 1 to ${count}, got ${JSON.stringify(v["edge"] ?? null)}`,
    };
  }
  const reply: EdgeChoice = { index: edge.data };
  const reason = Reason.safeParse(v["reason"]);
  if (reason.success) reply.reason = reason.data;
  return { ok: true, value: reply };
}

/** Whether a conditional gate opens, as a scope worker decided it, and why. */
interface GateDecision {
  open: boolean;
  reason?: string;
}

/** Parses a gate decision turn: `{ "open": true | false }`. */
export function parseGateReply(text: string): Parsed<GateDecision> {
  const fields = resultFields(text);
  if (!fields.ok) return fields;
  const v = fields.value;
  const open = z.boolean().safeParse(v["open"]);
  if (!open.success)
    return { ok: false, error: '"open" must be true or false' };
  const reply: GateDecision = { open: open.data };
  const reason = Reason.safeParse(v["reason"]);
  if (reason.success) reply.reason = reason.data;
  return { ok: true, value: reply };
}

/** Renders a value as an `ofs-result` block (used by prompts and the fake agent). */
export function resultBlock(value: Json): string {
  return ["```ofs-result", JSON.stringify(value), "```"].join("\n");
}
