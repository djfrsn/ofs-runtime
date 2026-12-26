/** The words of the events of a check that is made of a task's change after it was merged. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

const BY = { by: "human", actor: { kind: "person", name: "sam", via: "cli" } };

test("a task that checks says what it was asked and who does it", () => {
  expect(said("qa.asked", { ...BY, task: "t-done" })).toBe(
    "Asked to check the merged change of task t-done · human",
  );
  const chosen = {
    adapter: "codex",
    model: "acme/strong",
    role: "qa",
    independence: "different-family",
  };
  expect(said("qa.assigned", chosen)).toBe(
    "Checker Codex, acme/strong · role qa · different-family",
  );
});

test("a check after the merge says how it ended, who recorded it and what was found", () => {
  const returned = {
    ...BY,
    cycle: 2,
    result: "returned",
    replaces: 2,
    fix: "t-new",
    findings: [{ what: "the save button does nothing" }, { what: "a typo" }],
  };
  expect(said("qa.recorded", returned)).toBe(
    "Checked after the merge: returned · cycle 2 · corrected · task t-new started for it · sam",
  );
  expect(rowOf(event("qa.recorded", returned))).toMatchObject({
    tone: "plain",
    quote: "the save button does nothing · a typo",
  });
  // The second step of the agent: the same check, with what the review had said.
  expect(said("qa.recorded", { ...returned, compared: true })).toContain(
    "cycle 2 · compared with the review · ",
  );
  const unchecked = { ...BY, cycle: 1, result: "not-checked", findings: [] };
  expect(said("qa.recorded", unchecked)).toBe(
    "Checked after the merge: not checked · cycle 1 · sam",
  );
});
