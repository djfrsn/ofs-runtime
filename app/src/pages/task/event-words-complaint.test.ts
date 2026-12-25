/** The words of the events of complaints: what slowed an agent down, and what was decided about it. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

const GROUP = "c-1a2b3c4d";
const actor = { kind: "person", name: "alex", via: "cli" };

test("a complaint shows what happened, what it cost and how to see it again", () => {
  const payload = {
    visit: 1,
    what: "test/cart.test.ts fails one time in 5",
    how: "Run it 5 times",
    cost: "3 runs",
  };
  const words = said("complaint.reported", payload);
  for (const text of ["Slowed down", "3 runs", "Run it 5 times"])
    expect(words).toContain(text);
  expect(rowOf(event("complaint.reported", payload))?.quote).toBe(payload.what);
});

test("a dismissal and a fix name the group and the person", () => {
  const by = { group: GROUP, by: "alex", channel: "cli", actor };
  const dismissed = said("complaint.dismissed", { ...by, reason: "known" });
  for (const text of [GROUP, "dismissed", "alex", "known"])
    expect(dismissed).toContain(text);
  const fix = said("complaint.fix_started", by);
  for (const text of ["Started to fix", GROUP, "alex"])
    expect(fix).toContain(text);
});
