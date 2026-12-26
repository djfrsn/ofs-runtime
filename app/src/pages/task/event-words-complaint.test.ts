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

test("a sorting says what it was given and what came of it, and a complaint taken out its group", () => {
  expect(
    said("complaint.sort_started", { complaints: ["e-1", "e-2"] }),
  ).toContain("2 new");
  expect(said("complaint.sorted", { groups: [{ group: GROUP }] })).toContain(
    "1 group",
  );
  expect(said("complaint.sort_failed", { reason: "no answer" })).toContain(
    "no answer",
  );
  const taken = said("complaint.taken_out", { from: GROUP, by: "alex", actor });
  for (const text of [GROUP, "taken out", "alex"])
    expect(taken).toContain(text);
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
