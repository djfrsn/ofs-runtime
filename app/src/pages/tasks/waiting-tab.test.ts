// @module-tag ordinary
/** Which tasks that are under way the list has under Waiting, and which under Running. */
import { expect, test } from "vitest";
import { madeUpCost, madeUpId } from "../../data/made-up.ts";
import { tabOf } from "./model.ts";
import type { TaskData } from "./reads.ts";

const since = "2026-01-15T10:00:00.000Z";
const task = (other: Partial<TaskData>): TaskData => ({
  factory: { id: madeUpId("storefront", 0), name: "storefront" },
  id: "t-1",
  title: "Made up",
  status: "running",
  createdAt: since,
  cost: madeUpCost(1),
  rework: 0,
  ...other,
});

test("AC5: one that waits to run a step again is under Waiting by what it does, not under Running", () => {
  expect(tabOf(task({ status: "waiting_retry" }))).toBe("waiting");
  // A run that only looks whether it may go on has the status of one that runs.
  for (const kind of ["land-wait", "pull-checks"] as const)
    expect(tabOf(task({ doing: { kind, since } }))).toBe("waiting");
  expect(tabOf(task({ doing: { kind: "command", since, note: "x" } }))).toBe(
    "waiting",
  );
  expect(tabOf(task({ doing: { kind: "command", since } }))).toBe("running");
});

test("one that waits for a merge is under Waiting on you, whatever its status", () => {
  for (const status of ["running", "waiting_retry"])
    expect(tabOf(task({ status, doing: { kind: "merge", since } }))).toBe(
      "waiting_gate",
    );
});
