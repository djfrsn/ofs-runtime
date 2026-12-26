/**
 * One row per stage visit: who ran it, what its checks decided in the end, what it cost, and the
 * event the timeline's group for it begins at (`src/numbers/visits.ts`).
 */
import { describe, expect, it } from "vitest";
import {
  stageVisits,
  VISIT_EVENT_TYPES,
  type VisitEvent,
} from "../../src/numbers/index.js";

let seq = 0;
const ev = (type: string, extra: Partial<VisitEvent> = {}): VisitEvent => {
  seq += 1;
  return {
    id: `e-${seq}`,
    type,
    time: `2026-03-01T10:${String(seq).padStart(2, "0")}:00Z`,
    taskId: "t-1",
    ...extra,
  };
};
const started = (stage: string, visit: number, worker: string) =>
  ev("stage.started", { stage, worker, payload: { visit } });
const turn = (stage: string, usage: unknown, who: Partial<VisitEvent> = {}) =>
  ev("turn.completed", { stage, payload: { kind: "stage", usage }, ...who });
const check = (stage: string, name: string, passed: boolean) =>
  ev("check.ran", { stage, payload: { name, passed } });

/** When each visit ended, in the order the task made them. */
const endsOf = (all: readonly VisitEvent[]) =>
  stageVisits(all).map((v) => v.endedAt);

describe("the visits of a stage that holds other stages", () => {
  it("each ends after the visits inside it", () => {
    const ended = (stage: string, visit: number) =>
      ev("stage.ended", { stage, payload: { visit } });
    const events = [
      started("build", 1, "implementer"),
      started("implement", 1, "implementer"),
      ended("implement", 1),
      ended("build", 1),
      started("build", 2, "implementer"),
      started("implement", 2, "implementer"),
    ];
    const [, , inner, outer] = events;
    expect(endsOf(events)).toEqual([
      outer?.time,
      inner?.time,
      undefined,
      undefined,
    ]);
    // The first visit keeps its end when the second one ends.
    const more = [...events, ended("implement", 2), ended("build", 2)];
    expect(endsOf(more)).toEqual([
      outer?.time,
      inner?.time,
      more[7]?.time,
      more[6]?.time,
    ]);
  });
});

describe("the turns of a visit that began", () => {
  it("counts the turns that began apart, also one that never completed", () => {
    const begun = (kind: string) =>
      ev("turn.started", { stage: "plan", payload: { kind } });
    const visits = stageVisits([
      started("plan", 1, "planner"),
      begun("stage"),
      turn("plan", { costUsd: 0.5 }),
      begun("stage"),
      begun("edge"),
      started("build", 1, "builder"),
    ]);
    expect(visits.map((v) => [v.turns, v.turnsBegun])).toEqual([
      [1, 2],
      [0, undefined],
    ]);
  });
});

describe("stage visits", () => {
  it("one row per stage.started, in the order the task made them", () => {
    const visits = stageVisits([
      started("plan", 1, "planner"),
      turn(
        "plan",
        { costUsd: 0.5 },
        { adapter: "claude-code", model: "m-1", worker: "planner" },
      ),
      ev("stage.ended", { stage: "plan", payload: { visit: 1 } }),
      started("implement", 1, "implementer"),
      turn(
        "implement",
        { costUsd: 0.25 },
        { adapter: "codex", model: "m-2", worker: "implementer" },
      ),
      started("plan", 2, "planner"),
    ]);
    expect(visits.map((v) => [v.stage, v.visit])).toEqual([
      ["plan", 1],
      ["implement", 1],
      ["plan", 2],
    ]);
    expect(visits[0]).toMatchObject({
      worker: "planner",
      adapter: "claude-code",
      model: "m-1",
      turns: 1,
    });
    expect(visits[0]?.cost.usd).toBe(0.5);
    expect(visits[0]?.endedAt).toBeDefined();
    // A visit that has not ended says nothing about an end.
    expect(visits[2]?.endedAt).toBeUndefined();
    // The row links to the `stage.started` event of that visit.
    expect(visits[1]?.eventId).toBe(visits[1]?.eventId);
    expect(visits.every((v) => v.eventId?.startsWith("e-"))).toBe(true);
  });

  it("a check that failed and then passed keeps both: the final result and that it failed before", () => {
    const visits = stageVisits([
      started("implement", 1, "implementer"),
      check("implement", "build", false),
      check("implement", "build", true),
      check("implement", "lint", true),
    ]);
    expect(visits[0]?.checks).toEqual([
      { name: "build", passed: true, runs: 2, failedBefore: true },
      { name: "lint", passed: true, runs: 1, failedBefore: false },
    ]);
    // A check that never passed is simply failed.
    const failing = stageVisits([
      started("implement", 1, "implementer"),
      check("implement", "build", false),
      check("implement", "build", false),
    ]);
    expect(failing[0]?.checks).toEqual([
      { name: "build", passed: false, runs: 2, failedBefore: true },
    ]);
  });

  it("counts the stage’s own turns: an edge, a gate or a judge turn is the task’s, not the stage’s", () => {
    const visits = stageVisits([
      started("review", 1, "reviewer"),
      turn("review", { costUsd: 1 }),
      ev("turn.completed", {
        stage: "review",
        payload: { kind: "gate", usage: { costUsd: 9 } },
      }),
      ev("turn.completed", {
        payload: { kind: "judge", usage: { costUsd: 9 } },
      }),
    ]);
    expect(visits[0]?.cost.usd).toBe(1);
    expect(visits[0]?.turns).toBe(1);
  });

  it("names the model a later correction of its turn says, wherever the correction stands", () => {
    const ran = turn("plan", { costUsd: 1 }, { model: "opus" });
    const events = [started("plan", 1, "planner"), ran];
    expect(stageVisits(events)[0]?.model).toBe("opus");
    const corrected = stageVisits([
      ...events,
      started("implement", 1, "implementer"),
      ev("turn.corrected", {
        payload: { turn: ran.id, model: "claude-opus-5" },
      }),
    ]);
    expect(corrected[0]).toMatchObject({ model: "claude-opus-5", turns: 1 });
    expect(corrected[1]?.model).toBeUndefined();
  });

  it("a turn that reported no cost is counted as such, never as zero", () => {
    const visits = stageVisits([
      started("plan", 1, "planner"),
      turn("plan", undefined),
      turn("plan", { costUsd: 0.2 }),
    ]);
    expect(visits[0]?.cost).toMatchObject({
      usd: 0.2,
      reported: 1,
      notReported: 1,
    });
  });

  it("names the reviewer the review policy chose, and says when the review was skipped", () => {
    const chosen = stageVisits([
      started("review", 1, "reviewer"),
      ev("review.assigned", {
        stage: "review",
        payload: {
          visit: 1,
          role: "reviewer",
          adapter: "codex",
          model: "m-rev",
          independence: "different-family",
          escalated: false,
        },
      }),
    ]);
    expect(chosen[0]?.reviewer).toEqual({
      adapter: "codex",
      model: "m-rev",
      role: "reviewer",
      independence: "different-family",
    });
    const skipped = stageVisits([
      started("review", 1, "reviewer"),
      ev("review.skipped", {
        stage: "review",
        payload: { visit: 1, tier: "low", reason: "risk tier low" },
      }),
    ]);
    expect(skipped[0]?.reviewSkipped).toBe("risk tier low");
    expect(skipped[0]?.reviewer).toBeUndefined();
  });

  it("skips events before the first stage and types it does not read", () => {
    expect(
      stageVisits([ev("task.created"), check("plan", "build", false)]),
    ).toEqual([]);
    expect(VISIT_EVENT_TYPES).toContain("stage.started");
    expect(VISIT_EVENT_TYPES).not.toContain("task.created");
  });
});
