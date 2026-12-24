/** The words of the events of agent turns: requests, checks, the turn itself. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

test("the words of a request, a check and a turn", () => {
  expect(
    said("permission.decided", {
      tool: "bash",
      command: "npm install left-pad",
      decision: "denied",
    }),
  ).toBe("Denied bash: npm install left-pad");
  expect(
    said("permission.decided", {
      tool: "bash",
      command: "npm install left-pad",
      decision: "denied",
      reason: "no new packages",
    }),
  ).toBe("Denied bash: npm install left-pad · no new packages");
  expect(
    said("check.ran", {
      name: "npm test",
      passed: false,
      exitCode: 1,
      durationMs: 41_000,
    }),
  ).toBe("npm test failed · exit 1 · 41s");
  expect(
    rowOf(event("check.ran", { name: "npm test", passed: false }))?.tone,
  ).toBe("fail");
  expect(
    said("turn.completed", {
      kind: "stage",
      attempt: 1,
      toolCalls: 27,
      usage: { inputTokens: 241_000, outputTokens: 21_000, costUsd: 0.35 },
      durationMs: 207_000,
    }),
  ).toBe(
    "Agent turn · the stage's work · attempt 1 · 27 tool calls · 241k in / 21k out · $0.35 · 3m 27s",
  );
});
