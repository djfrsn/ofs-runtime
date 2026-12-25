import { createHash } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import {
  effectiveScorers,
  findScorer,
  isSampled,
  scoreTask,
} from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import { defined } from "./helpers.js";
import {
  addScorer,
  completedTasks,
  judgeScript,
  scorerFactory,
  SECRET,
  twoLabels,
} from "./scorer-setup.js";

/** Slug, target, status, label, score and passed of each result of the first scoring. */
const EXPECTED_RESULTS = [
  [
    "change-quality",
    { kind: "worker", name: "implementer" },
    "scored",
    "solid",
    1,
    true,
  ],
  [
    "impl-stage",
    { kind: "stage", name: "implement" },
    "failed",
    undefined,
    undefined,
    undefined,
  ],
  [
    "whole-task",
    { kind: "task" },
    "not-sampled",
    undefined,
    undefined,
    undefined,
  ],
];

/** Worker, harness and attempt of each judge turn of the first scoring. */
const EXPECTED_JUDGE_CALLS = [
  [
    "scorer:change-quality",
    { type: "claude-code", model: "claude-haiku-4-5" },
    1,
  ],
  [
    "scorer:change-quality",
    { type: "claude-code", model: "claude-haiku-4-5" },
    2,
  ],
  ["scorer:impl-stage", { type: "claude-code", model: "claude-haiku-4-5" }, 1],
  ["scorer:impl-stage", { type: "claude-code", model: "claude-haiku-4-5" }, 2],
];

describe("scorers", () => {
  useTempHome();

  it("builds the effective scorer from the scorerDefaults chain, never from workerDefaults", async () => {
    const factory = await scorerFactory();
    const byslug = Object.fromEntries(
      effectiveScorers(factory).map((s) => [s.slug, s]),
    );
    expect(Object.keys(byslug)).toEqual([
      "change-quality",
      "foreman-only",
      "impl-stage",
      "whole-task",
    ]);
    expect(byslug["change-quality"]).toMatchObject({
      name: "Change quality",
      target: { kind: "workers", workers: ["implementer"] },
      model: "claude-haiku-4-5",
      passingScore: 0.75,
      samplingRate: 100,
      validation: { minSamples: 20, minAgreement: 0.8 },
      maxAttempts: 3,
    });
    expect(byslug["impl-stage"]).toMatchObject({
      target: { kind: "stages", stages: ["implement"] },
      maxAttempts: 1,
      samplingRate: 100,
    });
    expect(byslug["whole-task"]?.model).toBe("judge-model-x");
    expect(findScorer(factory, "Whole task").slug).toBe("whole-task");
    expect(() => findScorer(factory, "nope")).toThrow('no scorer "nope"');

    delete factory.loaded.factory.data["scorerDefaults"];
    expect(findScorer(factory, "change-quality").model).toBeUndefined();
    expect(factory.loaded.factory.data["workerDefaults"]).toEqual({
      model: "claude-haiku-4-5",
    });
  });

  it("keeps the digest of the rubric and the labels as it was, which the record of an autonomy policy rests on", async () => {
    const factory = await scorerFactory();
    const text = JSON.stringify({
      rubric: "Rubric of whole-task.",
      labels: twoLabels.map((l) => ({ ...l, description: null })),
    });
    const { textDigest, rubricDigest } = findScorer(factory, "whole-task");
    expect(textDigest).toBe(createHash("sha256").update(text).digest("hex"));
    expect(rubricDigest).not.toBe(textDigest);
  });

  it("refuses unfinished tasks, and judges with the model that did the work where neither the scorer nor the machine names one", async () => {
    const factory = await scorerFactory();
    const store = Store.open(factory);
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent(() => reply.done()),
    });
    const queued = executor.createTask("Not run yet.");
    await expect(
      scoreTask({
        factory,
        store,
        taskId: queued.id,
        driver: new FakeAgent(judgeScript),
      }),
    ).rejects.toThrow(
      `task ${queued.id} is queued; a task is scored once it has completed or failed`,
    );
    await expect(
      scoreTask({
        factory,
        store,
        taskId: "t-zzzzzz",
        driver: new FakeAgent(judgeScript),
      }),
    ).rejects.toThrow("no task t-zzzzzz");
    const done = defined((await completedTasks(factory, store, 1))[0]);
    delete factory.loaded.factory.data["scorerDefaults"];
    const results = await scoreTask({
      factory,
      store,
      taskId: done,
      driver: new FakeAgent(judgeScript),
      scorer: "change-quality",
    });
    expect(results.map((r) => [r.status, r.judge])).toEqual([
      [
        "scored",
        {
          adapter: "claude-code",
          model: "claude-haiku-4-5",
          independence: "same-model-new-session",
        },
      ],
    ]);
    store.close();
  });

  it("samples deterministically by task id", async () => {
    const ids = Array.from(
      { length: 400 },
      (_, i) => `t-${(i * 7919).toString(36).padStart(6, "a")}`,
    );
    const picked = ids.filter((id) => isSampled("review-quality", id, 50));
    expect(picked.length).toBeGreaterThan(150);
    expect(picked.length).toBeLessThan(250);
    expect(ids.filter((id) => isSampled("review-quality", id, 50))).toEqual(
      picked,
    );
    expect(ids.every((id) => isSampled("x", id, 100))).toBe(true);
    expect(ids.some((id) => isSampled("x", id, 0))).toBe(false);

    const factory = await scorerFactory();
    addScorer(factory, "half", {
      name: "Half",
      scopeMode: "task",
      labels: twoLabels,
      passingScore: 0.5,
      samplingRate: 50,
    });
    const store = Store.open(factory);
    const tasks = await completedTasks(factory, store, 12);
    const statuses = async (): Promise<string[]> => {
      const out: string[] = [];
      for (const id of tasks) {
        const r = await scoreTask({
          factory,
          store,
          taskId: id,
          driver: new FakeAgent(judgeScript),
        });
        out.push(r.find((x) => x.slug === "half")?.status ?? "none");
      }
      return out;
    };
    const first = await statuses();
    expect(first.map((s) => s === "not-sampled")).toEqual(
      tasks.map((id) => !isSampled("half", id, 50)),
    );
    const second = await statuses();
    expect(second.map((s) => s === "not-sampled")).toEqual(
      first.map((s) => s === "not-sampled"),
    );
    store.close();
  });
});

describe("scoring a task", () => {
  useTempHome();

  it("scores the matching targets, re-asks on an unknown label, bounds the re-asks, and records events", async () => {
    const factory = await scorerFactory();
    const store = Store.open(factory);
    const taskId = defined((await completedTasks(factory, store, 1))[0]);
    const judge = new FakeAgent(judgeScript);
    const results = await scoreTask({
      factory,
      store,
      taskId,
      driver: judge,
    });

    expect(
      results.map((r) => [
        r.slug,
        r.target,
        r.status,
        r.label,
        r.score,
        r.passed,
      ]),
    ).toEqual(EXPECTED_RESULTS);
    // foreman-only does not apply: the foreman had no turn (its single edges are followed by code).
    expect(results.every((r) => r.validated === false)).toBe(true);
    expect(results[0]?.validation).toEqual({
      validated: false,
      reason:
        "no agreement record yet: label tasks it scored in the control room, or run `ofs score agreement`",
    });
    expect(results[1]?.reason).toBe(
      "no valid label after 2 judge turns: no ofs-result block found at the end of the reply",
    );

    // The judge ran on synthetic workers with the scorer chain's model, in empty scratch directories.
    expect(
      judge.calls.map((c) => [c.worker.id, c.worker.harness, c.meta.attempt]),
    ).toEqual(EXPECTED_JUDGE_CALLS);
    const first = judge.calls[0];
    expect(first?.kind).toBe("judge");
    expect(first?.cwd.startsWith(join(store.paths.dir, "judge"))).toBe(true);
    expect(first?.prompt).toContain("Rubric");
    expect(first?.prompt).toContain("Choose `solid` only when");
    expect(first?.prompt).toContain(
      "- `unverified` (score 0.5): The change looks right",
    );
    expect(first?.prompt).toContain(`changed tasks/fix-median for ${taskId}`);
    expect(first?.prompt).toContain("Ran node --test: 3 passing.");
    expect(judge.calls.some((c) => c.prompt.includes(SECRET))).toBe(false);
    expect(judge.calls[1]?.prompt).toContain(
      '"excellent" is not one of the labels (solid, unverified, wrong)',
    );
    expect(new Set(judge.calls.map((c) => c.sessionKey)).size).toBe(2);

    const events = store.events(taskId);
    const measure = events.filter((e) => e.type.startsWith("score."));
    expect(measure.map((e) => e.type)).toEqual([
      "score.rejected",
      "score.recorded",
      "score.rejected",
      "score.rejected",
      "score.failed",
    ]);
    const recorded = measure[1];
    expect(recorded?.type === "score.recorded" && recorded.payload).toEqual({
      scorer: "Change quality",
      slug: "change-quality",
      target: { kind: "worker", name: "implementer" },
      attempts: 2,
      label: "solid",
      score: 1,
      passingScore: 0.75,
      passed: true,
      reason: "tests ran and pass",
      validated: false,
      rubricDigest: findScorer(factory, "change-quality").rubricDigest,
      independence: "same-model-new-session",
      code: { given: false, reason: "the task has no repository" },
    });
    expect(recorded?.model).toBe("claude-haiku-4-5");
    expect(recorded?.worker).toBe("scorer:change-quality");
    expect(
      events.filter(
        (e) => e.type === "turn.completed" && e.payload.kind === "judge",
      ),
    ).toHaveLength(4);
    expect(store.turns(taskId).filter((t) => t.kind === "judge")).toHaveLength(
      4,
    );
    // Scoring never changes the task's state.
    expect(rebuildTaskState(events)).toEqual(store.taskState(taskId));
    expect(store.getTask(taskId)?.status).toBe("completed");

    // A second run does not judge again; `force` does.
    const again = await scoreTask({
      factory,
      store,
      taskId,
      driver: judge,
      scorer: "change-quality",
    });
    expect(again.map((r) => [r.status, r.label])).toEqual([
      ["already-scored", "solid"],
    ]);
    expect(judge.calls).toHaveLength(4);
    await scoreTask({
      factory,
      store,
      taskId,
      driver: judge,
      scorer: "change-quality",
      force: true,
    });
    expect(judge.calls).toHaveLength(6);

    // Naming a scorer is not automatic scoring: samplingRate 0 does not apply.
    const named = await scoreTask({
      factory,
      store,
      taskId,
      driver: judge,
      scorer: "whole-task",
    });
    expect(named.map((r) => [r.status, r.label, r.passed])).toEqual([
      ["scored", "good", true],
    ]);
    expect(judge.calls[judge.calls.length - 1]?.worker.harness.model).toBe(
      "judge-model-x",
    );
    store.close();
  });
});
