/**
 * The reasoning level of a judge's turns is in the record like any other turn's: its session is
 * recorded as it opens (`session.configured`), and a judge turn that throws after earlier ones
 * returned does not take those turns, and what they ran at, with it (decision D-effort-4).
 * Scripted fake judge; no model.
 */
import { describe, expect, it } from "vitest";
import { FakeAgent, type FakeScript } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { scoreTask } from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import { defined } from "./helpers.js";
import { completedTasks, scorerFactory } from "./scorer-setup.js";

/** A label the scorer does not define, then a judge that dies on the re-ask. */
const dyingJudge: FakeScript = (turn) => {
  if (turn.meta.attempt === 1)
    return { result: { label: "excellent", reason: "great" } };
  throw new Error("the judge's agent exited");
};

describe("the effort of a judge's turns", () => {
  useTempHome();

  it("is recorded as its session opens, and kept when a later judge turn throws", async () => {
    const factory = await scorerFactory();
    const store = Store.open(factory);
    const taskId = defined((await completedTasks(factory, store, 1))[0]);
    const judge = new FakeAgent(dyingJudge, {
      reportSessions: true,
      reasoningDefault: "medium",
    });
    await expect(
      scoreTask({
        factory,
        store,
        taskId,
        driver: judge,
        scorer: "change-quality",
      }),
    ).rejects.toThrow("the judge's agent exited");

    const events = store
      .events(taskId)
      .filter((e) => e.worker === "scorer:change-quality");
    expect(events.map((e) => e.type)).toEqual([
      "turn.started",
      "session.configured",
      "turn.started",
      "turn.completed",
      "score.rejected",
      "score.failed",
    ]);
    const medium = { level: "medium", source: "default" };
    const configured = events[1];
    expect(
      configured?.type === "session.configured" && configured.reasoning,
    ).toEqual(medium);
    const completed = events[3];
    expect(completed?.type === "turn.completed" && completed.reasoning).toEqual(
      medium,
    );
    const failed = events[5];
    expect(failed?.type === "score.failed" && failed.payload.reason).toBe(
      "judge turn 2 failed: the judge's agent exited",
    );
    expect(store.turns(taskId).filter((t) => t.kind === "judge")).toHaveLength(
      1,
    );
    store.close();
  });
});
