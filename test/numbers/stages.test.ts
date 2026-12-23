/**
 * The per-stage numbers of the factory map: entries into each stage, the most recent entries, and
 * how many tasks sit at each stage. Pure functions over events, as in docs/ui.md, "The numbers".
 */
import { describe, expect, it } from "vitest";
import {
  countByStage,
  emptyStageFacts,
  foldStageEntry,
  RECENT_ENTRIES,
  stageFacts,
  STAGE_EVENT_TYPES,
  type NumbersEvent,
} from "../../src/numbers/index.js";

function started(
  stage: string,
  taskId: string,
  visit: number,
  at: string,
): NumbersEvent {
  return {
    type: "stage.started",
    time: at,
    taskId,
    stage,
    payload: { visit, kind: "leaf", mode: "inline" },
  };
}

describe("stageFacts", () => {
  it("counts every entry into a stage, over every task", () => {
    const facts = stageFacts([
      started("plan", "t-a", 1, "2026-03-01T09:00:00.000Z"),
      started("build", "t-a", 1, "2026-03-01T09:01:00.000Z"),
      started("plan", "t-b", 1, "2026-03-01T09:02:00.000Z"),
      started("build", "t-a", 2, "2026-03-01T09:03:00.000Z"),
    ]);
    expect(facts.entries).toEqual({ plan: 2, build: 2 });
    // A task that comes back to a stage is one task there: build was entered twice by t-a.
    expect(facts.tasks).toEqual({ plan: 2, build: 1 });
    expect(facts.recent["build"]?.map((e) => [e.taskId, e.visit])).toEqual([
      ["t-a", 2],
      ["t-a", 1],
    ]);
  });

  it("keeps the most recent entries only, newest first", () => {
    const events = Array.from({ length: RECENT_ENTRIES + 7 }, (_, i) =>
      started(
        "plan",
        `t-${i}`,
        1,
        `2026-03-01T09:${String(i).padStart(2, "0")}:00.000Z`,
      ),
    );
    const facts = stageFacts(events);
    expect(facts.entries["plan"]).toBe(RECENT_ENTRIES + 7);
    expect(facts.recent["plan"]).toHaveLength(RECENT_ENTRIES);
    expect(facts.recent["plan"]?.[0]?.taskId).toBe(`t-${RECENT_ENTRIES + 6}`);
    expect(facts.recent["plan"]?.at(-1)?.taskId).toBe(`t-7`);
  });

  it("obeys a smaller keep", () => {
    const facts = stageFacts(
      [
        started("plan", "t-a", 1, "x"),
        started("plan", "t-b", 1, "y"),
        started("plan", "t-c", 1, "z"),
      ],
      2,
    );
    expect(facts.recent["plan"]?.map((e) => e.taskId)).toEqual(["t-c", "t-b"]);
  });

  it("skips anything but stage.started, and an event with no stage", () => {
    const facts = emptyStageFacts();
    foldStageEntry(facts, {
      type: "stage.ended",
      time: "a",
      stage: "plan",
      taskId: "t-a",
    });
    foldStageEntry(facts, { type: "stage.started", time: "a", taskId: "t-a" });
    foldStageEntry(facts, {
      type: "stage.started",
      time: "a",
      taskId: "t-a",
      stage: "",
    });
    expect(facts).toEqual({ entries: {}, tasks: {}, recent: {} });
  });

  it("reads a payload without a visit number as the first visit, and never fails on a strange payload", () => {
    const facts = stageFacts([
      { type: "stage.started", time: "a", taskId: "t-a", stage: "plan" },
      {
        type: "stage.started",
        time: "b",
        taskId: "t-b",
        stage: "plan",
        payload: "not an object",
      },
      {
        type: "stage.started",
        time: "c",
        stage: "plan",
        payload: { visit: "three" },
      },
    ]);
    expect(facts.entries["plan"]).toBe(3);
    expect(facts.recent["plan"]?.map((e) => e.visit)).toEqual([1, 1, 1]);
    // An event with no task id still counts; the id is empty, not guessed.
    expect(facts.recent["plan"]?.[0]?.taskId).toBe("");
  });

  it("names the one event type a reader has to fetch", () => {
    expect(STAGE_EVENT_TYPES).toEqual(["stage.started"]);
  });
});

describe("countByStage", () => {
  it("counts the tasks at each stage and leaves out the ones that have reached none", () => {
    expect(
      countByStage([
        { stage: "plan" },
        { stage: "build" },
        { stage: "plan" },
        {},
        { stage: "" },
      ]),
    ).toEqual({ plan: 2, build: 1 });
  });

  it("is empty for no task at all", () => {
    expect(countByStage([])).toEqual({});
  });
});
