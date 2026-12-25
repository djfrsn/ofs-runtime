/** The words of the events of a proposed improvement: asked for, proposed, approved, and its task. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

test("what was asked, proposed and approved, each with what it names", () => {
  expect(
    said("improvement.asked", {
      problem: "check failed: tests",
      evidence: ["e-1", "e-2"],
      by: "human",
      channel: "cli",
    }),
  ).toBe(
    "Asked to propose an improvement: check failed: tests · 2 signals · human via cli",
  );
  const proposed = { kind: "factory", title: "Run the tests", finding: "Why." };
  expect(said("improvement.proposed", proposed)).toBe(
    "Proposed an improvement · Run the tests",
  );
  expect(rowOf(event("improvement.proposed", proposed))?.quote).toBe("Why.");
  expect(said("improvement.proposed", { kind: "nothing", title: "" })).toBe(
    "Found nothing in common",
  );
  expect(said("improvement.approved", { task: "t-1", changed: true })).toBe(
    "Proposal approved, started task t-1 · with a changed request",
  );
  expect(said("improvement.approved", { task: "t-1", changed: false })).toBe(
    "Proposal approved, started task t-1",
  );
  expect(said("task.from_proposal", { proposal: "t-2", log: "secret" })).toBe(
    "Started from proposal t-2",
  );
});
