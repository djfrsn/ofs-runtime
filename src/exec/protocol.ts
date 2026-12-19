import type { Json, JsonObject } from "../model/types.js";

/**
 * The agent turn protocol: an agent ends its turn with a fenced `ofs-result` JSON block.
 * The runtime reads the last such block and ignores everything else in the message.
 */

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const BLOCK = /(^|\n)[ \t]*```ofs-result[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g;

export function lastResultBlock(text: string): Parsed<Json> {
  let body: string | undefined;
  for (const match of text.matchAll(BLOCK)) body = match[2];
  if (body === undefined)
    return {
      ok: false,
      error: "no ofs-result block found at the end of the reply",
    };
  try {
    return { ok: true, value: JSON.parse(body) as Json };
  } catch (error) {
    return {
      ok: false,
      error: `the ofs-result block is not valid JSON (${(error as Error).message})`,
    };
  }
}

function isObject(v: Json): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export type StageReply =
  | { status: "done"; outputs: JsonObject }
  | { status: "needs_gate"; gate: string; question: string };

/** Parses a stage turn's result. Gate names are checked by the executor, not here. */
export function parseStageReply(text: string): Parsed<StageReply> {
  const block = lastResultBlock(text);
  if (!block.ok) return block;
  const v = block.value;
  if (!isObject(v))
    return { ok: false, error: "the ofs-result block must be a JSON object" };
  if (v["status"] === "done") {
    const outputs = v["outputs"] ?? {};
    if (!isObject(outputs))
      return { ok: false, error: '"outputs" must be a JSON object' };
    return { ok: true, value: { status: "done", outputs } };
  }
  if (v["status"] === "needs_gate") {
    if (typeof v["gate"] !== "string" || v["gate"] === "")
      return { ok: false, error: '"needs_gate" requires a "gate" name' };
    if (typeof v["question"] !== "string" || v["question"].trim() === "") {
      return { ok: false, error: '"needs_gate" requires a "question"' };
    }
    return {
      ok: true,
      value: { status: "needs_gate", gate: v["gate"], question: v["question"] },
    };
  }
  return { ok: false, error: '"status" must be "done" or "needs_gate"' };
}

/** Parses an edge turn. `count` is the number of listed edges; the answer is 1-based. */
export function parseEdgeReply(
  text: string,
  count: number,
): Parsed<{ index: number; reason?: string }> {
  const block = lastResultBlock(text);
  if (!block.ok) return block;
  const v = block.value;
  if (!isObject(v))
    return { ok: false, error: "the ofs-result block must be a JSON object" };
  const edge = v["edge"];
  if (
    typeof edge !== "number" ||
    !Number.isInteger(edge) ||
    edge < 1 ||
    edge > count
  ) {
    return {
      ok: false,
      error: `"edge" must be a whole number from 1 to ${count}, got ${JSON.stringify(edge ?? null)}`,
    };
  }
  const reply: { index: number; reason?: string } = { index: edge };
  if (typeof v["reason"] === "string") reply.reason = v["reason"];
  return { ok: true, value: reply };
}

/** Parses a gate decision turn: `{ "open": true | false }`. */
export function parseGateReply(
  text: string,
): Parsed<{ open: boolean; reason?: string }> {
  const block = lastResultBlock(text);
  if (!block.ok) return block;
  const v = block.value;
  if (!isObject(v))
    return { ok: false, error: "the ofs-result block must be a JSON object" };
  if (typeof v["open"] !== "boolean")
    return { ok: false, error: '"open" must be true or false' };
  const reply: { open: boolean; reason?: string } = { open: v["open"] };
  if (typeof v["reason"] === "string") reply.reason = v["reason"];
  return { ok: true, value: reply };
}

/** Renders a value as an `ofs-result` block (used by prompts and the fake agent). */
export function resultBlock(value: Json): string {
  return ["```ofs-result", JSON.stringify(value), "```"].join("\n");
}
