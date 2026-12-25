/** The words of the event of a check that was made of a task's change after it was merged. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

const BY = { by: "human", actor: { kind: "person", name: "sam", via: "cli" } };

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
  const unchecked = { ...BY, cycle: 1, result: "not-checked", findings: [] };
  expect(said("qa.recorded", unchecked)).toBe(
    "Checked after the merge: not checked · cycle 1 · sam",
  );
});
