/** The words of the events of agent turns: requests, checks, the turn itself. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

test.each([
  [{ result: "success", exitCode: 0, durationMs: 40 }, "Command ended"],
  [{ result: "success", exitCode: 0, durationMs: 4000 }, "Command ended · 4s"],
  [
    { result: "failed", exitCode: 1, durationMs: 40 },
    "Command failed · exit 1 · 0s",
  ],
  [
    {
      result: "bad-outputs",
      exitCode: 0,
      durationMs: 40,
      reason: "no JSON object",
    },
    "Command bad-outputs · exit 0 · 0s · no JSON object",
  ],
  [{ result: "success", exitCode: 3, durationMs: 40 }, "Command ended"],
  [{ exitCode: 0, durationMs: 40 }, "Command ended"],
])("a command that ended as %j is told as %j", (payload, words) => {
  expect(said("command.ended", payload)).toBe(words);
  expect(rowOf(event("command.ended", payload))?.icon).toBe(
    words.startsWith("Command ended") ? "check" : "cross",
  );
});

test.each([
  [true, "Waiting: the agent refused the turn for its usage limit"],
  [false, "Waiting: the turn was not asked, its agent is at its usage limit"],
])("a turn at a usage limit (refused: %j) is told as %j", (refused, words) => {
  const limit = { harness: "claude-code", what: "weekly limit" };
  expect(said("turn.limited", { ...limit, refused })).toBe(
    `${words} · claude-code · weekly limit`,
  );
});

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
  // A pass that a new try of the delivery counts again: no time of its own.
  expect(
    said("check.ran", {
      name: "npm test",
      passed: true,
      exitCode: 0,
      durationMs: 0,
      passedBefore: "e-1",
    }),
  ).toBe("npm test passed · before on this commit, not run again");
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
