// @module-tag ordinary
/**
 * One short turn of each adapter in which the model has to think, to see that its thinking is kept,
 * in what form, and what the turn cost. Spends a little model credit. Run with
 * `npm run test:real -- test/real/thinking.test.ts`; never in CI. The models are chosen with
 * OFS_REAL_CLAUDE_MODEL and the variables of `presets.test.ts`. An agent that is not installed or
 * not signed in is skipped. Codex sends headings, and not in every turn.
 */
import { describe, expect, it } from "vitest";
import { LIVE_CASES, liveTurn } from "./live-turn.js";

const PROMPT =
  "Read math.mjs with a tool. Then, without tools: how many ordered triples (a,b,c) of positive integers with a<b<c have a+b+c=30 and a product divisible by 10? Think step by step, then reply with the number only.";

describe.each(LIVE_CASES)("the thinking of %s, real model", (type, model) => {
  it("is in the record of the turn", async (t) => {
    const began = Date.now();
    const turn = await liveTurn([type, model], PROMPT);
    if ("notHere" in turn) return t.skip(`${type}: ${turn.notHere}`);
    const { result, sink } = turn;
    const entries = result.conversation ?? [];
    const thoughts = entries.flatMap((entry) =>
      entry.type === "thinking" ? [sink.text(entry.text)] : [],
    );
    console.log(
      `[${type}] ${Date.now() - began} ms, usage=${JSON.stringify(result.usage)}, thoughts of ${thoughts.map((text) => text.length).join(", ") || "none"} characters: ${JSON.stringify(thoughts[0]?.slice(0, 200))}`,
    );
    expect(entries.map((entry) => entry.type)).toContain("call");
    if (type !== "codex") expect(thoughts.join("").trim()).not.toBe("");
  });
});
