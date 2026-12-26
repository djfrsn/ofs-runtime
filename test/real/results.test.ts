// @module-tag ordinary
/**
 * One short turn of each adapter that reads a file, runs two commands and changes a file, to see
 * that what came back is in its record (docs/harness.md, "What came back"). Spends a little model
 * credit. Run with `npm run test:real -- test/real/results.test.ts`; never in CI. The models are
 * chosen as in `thinking.test.ts`, and an agent that is not installed or not signed in is skipped.
 */
import { describe, expect, it } from "vitest";
import { callsIn } from "../harness/conversation-kit.js";
import { LIVE_CASES, liveTurn } from "./live-turn.js";

const PROMPT =
  "Do these one after the other, each as its own tool call: 1. read math.mjs; 2. run the shell command `sleep 1; echo first; sleep 1; echo second`; 3. run the shell command `node --test`, which fails; 4. change `a - b` to `a + b` in math.mjs with your file editing tool. Then reply DONE.";

describe.each(LIVE_CASES)("what came back to %s, real model", (type, model) => {
  it("is in the record of the turn", async (t) => {
    const turn = await liveTurn([type, model], PROMPT);
    if ("notHere" in turn) return t.skip(`${type}: ${turn.notHere}`);
    const { result, sink } = turn;
    const calls = callsIn(result.conversation).map((entry) => ({
      kind: entry.result.kind,
      exitCode: entry.result.exitCode,
      path: entry.locations?.[0]?.path,
      text: entry.result.parts.map((part) => sink.text(part)).join("\n"),
    }));
    expect(calls).toContainEqual(
      expect.objectContaining({
        kind: "file",
        path: "math.mjs",
        text: expect.stringContaining("return a - b"),
      }),
    );
    expect(calls).toContainEqual(
      expect.objectContaining({
        kind: "output",
        // Claude Code says the code only of a command that failed.
        exitCode: type === "claude-code" ? undefined : 0,
        text: expect.stringMatching(/first\s+second/),
      }),
    );
    expect(calls).toContainEqual(
      expect.objectContaining({
        kind: "output",
        exitCode: 1,
        text: expect.stringContaining("fail 1"),
      }),
    );
    expect(calls).toContainEqual(
      expect.objectContaining({
        kind: "change",
        path: "math.mjs",
        text: expect.stringContaining("return a + b"),
      }),
    );
  });
});
