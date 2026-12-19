import { expect, test } from "vitest";
import { sheetState } from "./evidence.tsx";
import { groupEvents } from "./groups.ts";
import {
  actor,
  byteSize,
  duration,
  money,
  shortSha,
  since,
  stamp,
  timeOfDay,
  tokens,
} from "./task-format.ts";
import { ev } from "./test-data.ts";

test("money, tokens, durations and sizes read as the current page writes them", () => {
  expect(money(0)).toBe("$0.00");
  expect(money(0.0042)).toBe("$0.0042");
  expect(money(1.5)).toBe("$1.50");
  expect(money(1234.4)).toBe("$1,234");
  expect(tokens(null)).toBe("not reported");
  expect(tokens(820)).toBe("820");
  expect(tokens(8200)).toBe("8.2k");
  expect(tokens(34_000)).toBe("34k");
  expect(tokens(1_200_000)).toBe("1.2M");
  expect(duration(45_000)).toBe("45s");
  expect(duration(12 * 60_000)).toBe("12m");
  expect(duration(3 * 3_600_000 + 5 * 60_000)).toBe("3h 05m");
  expect(duration(52 * 3_600_000)).toBe("2d 4h");
  expect(duration(-5)).toBe("0s");
  expect(byteSize(512)).toBe("512 B");
  expect(byteSize(3482)).toBe("3.4 KB");
  expect(shortSha(undefined)).toBe("—");
  expect(shortSha("")).toBe("—");
  expect(shortSha("65e7b5e78d151eaefe42")).toBe("65e7b5e78d");
});

test("times are local and say a gap as a dash", () => {
  expect(stamp(undefined)).toBe("—");
  expect(stamp("not a time")).toBe("not a time");
  expect(stamp("2026-03-08T08:15:01")).toBe("2026-03-08 08:15:01");
  expect(timeOfDay("2026-03-08T08:15:01")).toBe("08:15:01");
  expect(since(undefined, "2026-03-08T12:00:00Z")).toBe("—");
  expect(since("2026-03-08T11:00:00Z", "2026-03-08T12:00:00Z")).toBe("1h 00m");
});

test("an action by a script, a test, CI or a bot is never a person's", () => {
  expect(actor("dana", "cli", true).person).toBe(true);
  expect(actor("dana", "cli", false).person).toBe(false);
  expect(actor("dana", "ci-runner", true).person).toBe(false);
  expect(actor("test-operator", "cli", true).person).toBe(false);
  const unknown = actor(undefined, undefined, undefined);
  expect(unknown.person).toBe(false);
  expect(unknown.text).toBe(
    "by unknown via unknown — whether a person typed it is not recorded",
  );
});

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
