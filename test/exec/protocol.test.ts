/**
 * The agent turn protocol: a reply whose `ofs-result` block is malformed gets the documented
 * error (which the executor sends back to the agent), never a crash and never a result.
 */
import { describe, expect, it } from "vitest";
import {
  lastResultBlock,
  parseEdgeReply,
  parseGateReply,
  parseStageReply,
  resultBlock,
} from "../../src/exec/protocol.js";

const block = (body: string) => `Done.\n\`\`\`ofs-result\n${body}\n\`\`\`\n`;

describe("the ofs-result block", () => {
  it("a reply without a block, or with a block that is not JSON, is an error", () => {
    expect(lastResultBlock("no block here")).toEqual({
      ok: false,
      error: "no ofs-result block found at the end of the reply",
    });
    const bad = lastResultBlock(block("{ not json"));
    expect(bad.ok).toBe(false);
    expect(bad.ok ? "" : bad.error).toMatch(
      /^the ofs-result block is not valid JSON \(.+\)$/,
    );
  });

  it("only the last block counts", () => {
    expect(
      parseStageReply(
        `${block('{"status":"done","outputs":{"a":1}}')}${block('{"status":"done","outputs":{"a":2}}')}`,
      ),
    ).toEqual({ ok: true, value: { status: "done", outputs: { a: 2 } } });
  });

  it.each([
    ["an array", "[1, 2]"],
    ["null", "null"],
    ["a string", '"done"'],
  ])("a block that is %s is not a result", (_name, body) => {
    const error = {
      ok: false,
      error: "the ofs-result block must be a JSON object",
    };
    expect(parseStageReply(block(body))).toEqual(error);
    expect(parseEdgeReply(block(body), 2)).toEqual(error);
    expect(parseGateReply(block(body))).toEqual(error);
  });
});

describe("a stage reply", () => {
  it("done without outputs has empty outputs; outputs that are not an object are an error", () => {
    expect(parseStageReply(block('{"status":"done"}'))).toEqual({
      ok: true,
      value: { status: "done", outputs: {} },
    });
    expect(parseStageReply(block('{"status":"done","outputs":[1]}'))).toEqual({
      ok: false,
      error: '"outputs" must be a JSON object',
    });
  });

  it("a gate request with an empty or missing gate name, or a blank question, is an error", () => {
    for (const body of [
      '{"status":"needs_gate","gate":"","question":"Ship?"}',
      '{"status":"needs_gate","question":"Ship?"}',
    ])
      expect(parseStageReply(block(body))).toEqual({
        ok: false,
        error: '"needs_gate" requires a "gate" name',
      });
    expect(
      parseStageReply(
        block('{"status":"needs_gate","gate":"ship","question":"  "}'),
      ),
    ).toEqual({ ok: false, error: '"needs_gate" requires a "question"' });
    expect(
      parseStageReply(
        block('{"status":"needs_gate","gate":"ship","question":"Ship?"}'),
      ),
    ).toEqual({
      ok: true,
      value: { status: "needs_gate", gate: "ship", question: "Ship?" },
    });
  });

  it("any other status is an error", () => {
    expect(parseStageReply(block('{"status":"finished"}'))).toEqual({
      ok: false,
      error: '"status" must be "done" or "needs_gate"',
    });
  });
});

describe("an edge reply", () => {
  it("an edge out of range or missing is an error that says what was given", () => {
    expect(parseEdgeReply(block('{"edge":3}'), 2)).toEqual({
      ok: false,
      error: '"edge" must be a whole number from 1 to 2, got 3',
    });
    expect(parseEdgeReply(block("{}"), 2)).toEqual({
      ok: false,
      error: '"edge" must be a whole number from 1 to 2, got null',
    });
  });

  it("keeps a reason that is text and drops one that is not", () => {
    expect(
      parseEdgeReply(block('{"edge":1,"reason":"tests pass"}'), 2),
    ).toEqual({
      ok: true,
      value: { index: 1, reason: "tests pass" },
    });
    expect(parseEdgeReply(block('{"edge":2,"reason":7}'), 2)).toEqual({
      ok: true,
      value: { index: 2 },
    });
  });
});

describe("a gate decision", () => {
  it("open must be a boolean; a reason that is text is kept", () => {
    expect(parseGateReply(block('{"open":"yes"}'))).toEqual({
      ok: false,
      error: '"open" must be true or false',
    });
    expect(parseGateReply(block('{"open":false,"reason":"no risk"}'))).toEqual({
      ok: true,
      value: { open: false, reason: "no risk" },
    });
    expect(parseGateReply(block('{"open":true,"reason":null}'))).toEqual({
      ok: true,
      value: { open: true },
    });
  });

  it("a block the runtime renders reads back as the same value", () => {
    expect(parseGateReply(`ok\n${resultBlock({ open: true })}`)).toEqual({
      ok: true,
      value: { open: true },
    });
  });
});
