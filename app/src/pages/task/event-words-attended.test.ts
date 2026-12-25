/** The words of the event of an agent that is passed over because nobody attends the task. */
import { expect, test } from "vitest";
import { said } from "./event-said.ts";

test.each([
  [
    { takes: { harness: "codex", model: "gpt-5.6-luna" } },
    "lifecycle-worker runs on codex / gpt-5.6-luna",
  ],
  [{}, "Waiting: no agent may do the work of lifecycle-worker"],
])("an agent passed over with %j is told as %j", (takes, words) => {
  const payload = {
    passed: [{ harness: "antigravity", model: "gemini-4-hydrogen" }],
    reason: "nobody asked for the work",
    ...takes,
  };
  expect(said("agent.passed_over", payload)).toBe(
    `${words} · passed over antigravity / gemini-4-hydrogen · nobody asked for the work`,
  );
});
