import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import {
  FakeAgent,
  reply,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import type { EffectiveFactory, JsonObject } from "../../src/model/types.js";
import {
  agreementFile,
  cohensKappa,
  computeAgreement,
  effectiveScorers,
  findScorer,
  isSampled,
  readHumanLabels,
  scorerValidation,
  scoreTask,
  writeAgreement,
} from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import { loadBenchFactory } from "./helpers.js";

const SECRET = "value-that-must-never-reach-a-judge";

function addScorer(
  factory: EffectiveFactory,
  slug: string,
  data: JsonObject,
  body = `Rubric of ${slug}.`,
): void {
  factory.loaded.scorers[slug] = {
    file: `scorers/${slug}/scorer.md`,
    data,
    body,
  };
}

const twoLabels = [
  { value: "good", score: 1 },
  { value: "bad", score: 0 },
];

async function scorerFactory(): Promise<EffectiveFactory> {
  const factory = await loadBenchFactory();
  addScorer(factory, "impl-stage", {
    name: "Implement stage",
    stages: ["implement"],
    labels: twoLabels,
    passingScore: 0.5,
    "x-ofs": { maxAttempts: 1 },
  });
  addScorer(factory, "whole-task", {
    name: "Whole task",
    scopeMode: "task",
    labels: twoLabels,
    passingScore: 0.5,
    samplingRate: 0,
    model: "judge-model-x",
  });
  addScorer(factory, "foreman-only", {
    name: "Foreman only",
    workers: ["foreman"],
    labels: twoLabels,
    passingScore: 0.5,
  });
  return factory;
}

/** Runs the bench factory's blueprint (foreman -> implement -> end) for `n` tasks. */
async function completedTasks(
  factory: EffectiveFactory,
  store: Store,
  n: number,
): Promise<string[]> {
  const agent = new FakeAgent((turn) =>
    reply.done(
      { summary: `changed tasks/fix-median for ${turn.taskId}` },
      { text: "Ran node --test: 3 passing." },
    ),
  );
  const executor = new Executor({
    factory,
    store,
    driver: agent,
    env: { OFS_TEST_SECRET: SECRET },
  });
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) {
    const task = executor.createTask(`Fix the median, request ${i + 1}.`);
    await executor.run(task.id);
    ids.push(task.id);
  }
  return ids;
}

/** change-quality: first an unknown label, then `solid`. impl-stage: never a valid answer. whole-task: `good`. */
const judgeScript: FakeScript = (turn) => {
  if (turn.kind !== "judge") throw new Error("only judge turns expected");
  switch (turn.worker.id) {
    case "scorer:change-quality":
      return turn.meta.attempt === 1
        ? { result: { label: "excellent", reason: "great" } }
        : { result: { label: "solid", reason: "tests ran and pass" } };
    case "scorer:impl-stage":
      return { raw: "I think it is fine." };
    default:
      return { result: { label: "good", reason: "fine" } };
  }
};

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

  it("scores the matching targets, re-asks on an unknown label, bounds the re-asks, and records events", async () => {
    const factory = await scorerFactory();
    const store = Store.open(factory);
    const [taskId] = await completedTasks(factory, store, 1);
    const judge = new FakeAgent(judgeScript);
    const results = await scoreTask({
      factory,
      store,
      taskId: taskId as string,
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
    ).toEqual([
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
    ]);
    // foreman-only does not apply: the foreman had no turn (its single edges are followed by code).
    expect(results.every((r) => r.validated === false)).toBe(true);
    expect(results[0]?.validation).toEqual({
      validated: false,
      reason: "no agreement record (run `ofs score agreement`)",
    });
    expect(results[1]?.reason).toBe(
      "no valid label after 2 judge turns: no ofs-result block found at the end of the reply",
    );

    // The judge ran on synthetic workers with the scorer chain's model, in empty scratch directories.
    expect(
      judge.calls.map((c) => [c.worker.id, c.worker.harness, c.meta.attempt]),
    ).toEqual([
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
      [
        "scorer:impl-stage",
        { type: "claude-code", model: "claude-haiku-4-5" },
        1,
      ],
      [
        "scorer:impl-stage",
        { type: "claude-code", model: "claude-haiku-4-5" },
        2,
      ],
    ]);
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

    const events = store.events(taskId as string);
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
    });
    expect(recorded?.model).toBe("claude-haiku-4-5");
    expect(recorded?.worker).toBe("scorer:change-quality");
    expect(
      events.filter(
        (e) => e.type === "turn.completed" && e.payload.kind === "judge",
      ),
    ).toHaveLength(4);
    expect(
      store.turns(taskId as string).filter((t) => t.kind === "judge"),
    ).toHaveLength(4);
    // Scoring never changes the task's state.
    expect(rebuildTaskState(events)).toEqual(store.taskState(taskId as string));
    expect(store.getTask(taskId as string)?.status).toBe("completed");

    // A second run does not judge again; `force` does.
    const again = await scoreTask({
      factory,
      store,
      taskId: taskId as string,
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
      taskId: taskId as string,
      driver: judge,
      scorer: "change-quality",
      force: true,
    });
    expect(judge.calls).toHaveLength(6);

    // Naming a scorer is not automatic scoring: samplingRate 0 does not apply.
    const named = await scoreTask({
      factory,
      store,
      taskId: taskId as string,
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

  it("refuses unfinished tasks and reports a missing judge model", async () => {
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
    const [done] = await completedTasks(factory, store, 1);
    delete factory.loaded.factory.data["scorerDefaults"];
    const results = await scoreTask({
      factory,
      store,
      taskId: done as string,
      driver: new FakeAgent(judgeScript),
      scorer: "change-quality",
    });
    expect(results.map((r) => [r.status, r.reason])).toEqual([
      [
        "no-model",
        "no judge model: set `model` on the scorer or `scorerDefaults.model` in factory.yaml",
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

describe("scorer agreement", () => {
  const home = useTempHome();

  it("computes Cohen's kappa, and null when it is undefined", () => {
    const pairs = [
      { human: "a", judge: "a" },
      { human: "a", judge: "b" },
      { human: "b", judge: "b" },
      { human: "b", judge: "b" },
    ];
    expect(cohensKappa(pairs, ["a", "b"])).toBeCloseTo(0.5, 10);
    expect(cohensKappa([{ human: "a", judge: "a" }], ["a", "b"])).toBeNull();
    expect(cohensKappa([], ["a", "b"])).toBeNull();
  });

  it("validates a scorer only above the thresholds, and a rubric edit invalidates the record", async () => {
    const factory = await loadBenchFactory();
    const store = Store.open(factory);
    const tasks = await completedTasks(factory, store, 20);
    const judge = new FakeAgent(() => ({
      result: { label: "solid", reason: "ok" },
    }));
    for (const id of tasks)
      await scoreTask({ factory, store, taskId: id, driver: judge });
    const scorer = findScorer(factory, "change-quality");
    const labelsFile = join(home.home, "labels.yaml");
    const write = (
      wrong: number,
      count = tasks.length,
    ): Record<string, string> => {
      const lines = tasks
        .slice(0, count)
        .map((id, i) => `${id}: ${i < wrong ? "wrong" : "solid"}`);
      writeFileSync(labelsFile, `${lines.join("\n")}\n`);
      return readHumanLabels(labelsFile);
    };

    // 15 of 20 agree: 75% is below 80%.
    const low = computeAgreement({ store, scorer, human: write(5) });
    expect(low).toMatchObject({
      n: 20,
      agreement: 0.75,
      validated: false,
      unmatched: [],
    });
    writeAgreement(store.paths, low);
    expect(scorerValidation(store.paths, scorer)).toMatchObject({
      validated: false,
      reason:
        "agreement 75% on n=20 is below the thresholds (n >= 20, agreement >= 80%)",
    });

    // 10 labels, all agreeing: too few.
    const few = computeAgreement({ store, scorer, human: write(0, 10) });
    expect(few).toMatchObject({ n: 10, agreement: 1, validated: false });

    // 18 of 20 agree: validated. Kappa is 0 here: the judge always says the same thing.
    const high = computeAgreement({
      store,
      scorer,
      human: write(2),
      now: () => Date.UTC(2026, 5, 1),
    });
    expect(high).toMatchObject({
      n: 20,
      agreement: 0.9,
      kappa: 0,
      validated: true,
      thresholds: { minSamples: 20, minAgreement: 0.8 },
      computedAt: "2026-06-01T00:00:00.000Z",
    });
    const file = writeAgreement(store.paths, high);
    expect(file).toBe(agreementFile(store.paths, "change-quality"));
    expect(file.startsWith(join(home.home, "factories"))).toBe(true);
    expect(scorerValidation(store.paths, scorer).validated).toBe(true);

    // Scores made now carry validated: true.
    const [extra] = await completedTasks(factory, store, 1);
    const scored = await scoreTask({
      factory,
      store,
      taskId: extra as string,
      driver: judge,
    });
    expect(scored[0]).toMatchObject({ status: "scored", validated: true });

    // Editing the rubric invalidates the record, and old judge labels no longer count.
    const file2 = factory.loaded.scorers["change-quality"];
    if (!file2) throw new Error("missing scorer");
    file2.body = `${file2.body}\nAlso check the commit message.\n`;
    const edited = findScorer(factory, "change-quality");
    expect(edited.rubricDigest).not.toBe(scorer.rubricDigest);
    expect(scorerValidation(store.paths, edited)).toMatchObject({
      validated: false,
      reason: "the rubric or labels changed since the agreement record",
    });
    expect(
      computeAgreement({ store, scorer: edited, human: write(2) }),
    ).toMatchObject({ n: 0, agreement: null, validated: false });
    expect(
      (
        await scoreTask({
          factory,
          store,
          taskId: tasks[0] as string,
          driver: judge,
        })
      )[0],
    ).toMatchObject({ status: "scored", validated: false });
    store.close();
  });

  it("rejects labels the scorer does not define and accepts <task>/<target> keys", async () => {
    const factory = await loadBenchFactory();
    const store = Store.open(factory);
    const [id] = await completedTasks(factory, store, 1);
    await scoreTask({
      factory,
      store,
      taskId: id as string,
      driver: new FakeAgent(() => ({
        result: { label: "wrong", reason: "no" },
      })),
    });
    const scorer = findScorer(factory, "change-quality");
    expect(() =>
      computeAgreement({ store, scorer, human: { [id as string]: "great" } }),
    ).toThrow(
      `labels not defined by scorer Change quality: ${id}: great (labels: solid, unverified, wrong)`,
    );
    const record = computeAgreement({
      store,
      scorer,
      human: { [`${id}/implementer`]: "wrong", "t-nothere": "solid" },
    });
    expect(record).toMatchObject({
      n: 1,
      agreement: 1,
      unmatched: ["t-nothere"],
      pairs: [{ key: `${id}/implementer`, human: "wrong", judge: "wrong" }],
    });
    store.close();
  });
});
