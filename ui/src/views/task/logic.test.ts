// @vitest-environment node
import { expect, test } from "vitest";
import { sheetState } from "./evidence.tsx";
import { groupEvents } from "./groups.ts";
import { ev } from "./test-data.ts";

test("events group by stage visit, with the task's start first and scoring after the run", () => {
  const groups = groupEvents([
    ev("task.created", {}),
    ev("stage.started", { visit: 1, mode: "child" }, { stage: "plan" }),
    ev("turn.completed", { kind: "stage" }),
    ev("stage.started", { visit: 2 }, { stage: "plan" }, ["worker"]),
    ev("turn.started", { kind: "judge" }),
    ev("score.recorded", {}),
    ev("score.recorded", {}),
  ]);
  expect(
    groups.map((g) => [g.key, g.kind, g.stage, g.visit, g.events.length]),
  ).toEqual([
    ["g0", "task", undefined, undefined, 1],
    ["g1", "stage", "plan", 1, 2],
    ["g2", "stage", "plan", 2, 1],
    ["g3", "scoring", undefined, undefined, 3],
  ]);
  expect(groups[1]?.mode).toBe("child");
  expect(groupEvents([ev("score.failed", {})])[0]?.kind).toBe("scoring");
  expect(groupEvents([ev("turn.completed", "odd")])[0]?.kind).toBe("task");
});

test("the evidence sheet needs a plan recorded and that same plan approved", () => {
  expect(sheetState([])).toBe("none");
  expect(sheetState([ev("proof.plan.approved", { planDigest: "a" })])).toBe(
    "none",
  );
  const recorded = ev("proof.plan.recorded", { planDigest: "a" });
  expect(sheetState([recorded])).toBe("unapproved");
  expect(
    sheetState([recorded, ev("proof.plan.approved", { planDigest: "a" })]),
  ).toBe("approved");
  expect(
    sheetState([
      recorded,
      ev("proof.plan.approved", { planDigest: "a" }),
      ev("proof.plan.recorded", { planDigest: "b" }),
    ]),
  ).toBe("unapproved");
});
