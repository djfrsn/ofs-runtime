// @module-tag data
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import {
  agreementFile,
  findScorer,
  labelsFile,
  scorerValidation,
  scoreTask,
} from "../../src/measure/index.js";
import {
  NoSuchLabelError,
  NoSuchSampleError,
  recordLabel,
} from "../../src/measure/label-write.js";
import {
  labelSamples,
  readLabels,
  walkOf,
  walkState,
  type LabelSample,
} from "../../src/measure/labels.js";
import { useTempHome } from "../exec/helpers.js";
import { loadBenchFactory } from "./helpers.js";
import { completedTasks } from "./scorer-setup.js";

const SAM = { kind: "person", name: "sam", via: "control-room" } as const;

/** Twenty tasks of the bench factory, the judge calling every second one `wrong`. */
async function scored() {
  const factory = await loadBenchFactory();
  const store = Store.open(factory);
  const tasks = await completedTasks(factory, store, 20);
  const wrong = new Set(tasks.filter((_, at) => at % 2 === 0));
  const judge = new FakeAgent((turn) => ({
    result: {
      label: wrong.has(turn.taskId) ? "wrong" : "solid",
      reason: "as scripted",
    },
  }));
  for (const id of tasks)
    await scoreTask({ factory, store, taskId: id, driver: judge });
  return { store, scorer: findScorer(factory, "change-quality"), tasks };
}

/** `t-1/implementer`, …: samples as the walk reads them, the first `failed` of them failed. */
const samplesOf = (failed: number, passed: number): LabelSample[] =>
  Array.from({ length: failed + passed }, (_, at) => ({
    key: `t-${at}/implementer`,
    taskId: `t-${at}`,
    target: { kind: "worker", name: "implementer" },
    event: `e-${at}`,
    model: "judge",
    askedModel: "judge",
    at: "2026-03-01T10:00:00.000Z",
    judge: {
      label: at < failed ? "wrong" : "solid",
      score: at < failed ? 0 : 1,
      passed: at >= failed,
      reason: "",
    },
  }));

const NEEDS = {
  slug: "quality",
  validation: { minSamples: 20, minAgreement: 0.8 },
};
const failedIn = (samples: readonly LabelSample[]) =>
  samples.filter(({ judge }) => !judge.passed).length;

describe("the samples a person is asked to label", () => {
  it("are twenty with half of them failed ones, in an order that is the same on every reading", () => {
    const samples = samplesOf(15, 40);
    const walk = walkOf(NEEDS, samples, []);
    expect(walk).toHaveLength(20);
    expect(failedIn(walk)).toBe(10);
    expect(walkOf(NEEDS, samples.toReversed(), [])).toEqual(walk);
    // A sample that has a label stays in the walk, whatever the choice would be without it.
    const outside = samples.find((s) => !walk.includes(s));
    if (outside === undefined) throw new Error("every sample is in the walk");
    const again = walkOf(NEEDS, samples, [outside.key]);
    expect(again).toContain(outside);
    expect(again).toHaveLength(20);
  });

  it("are ten of each kind also for a scorer that asks for fewer labels, and all there are where there are fewer", () => {
    const few = { ...NEEDS, validation: { minSamples: 4, minAgreement: 0.8 } };
    const walk = walkOf(few, samplesOf(30, 30), []);
    expect([walk.length, failedIn(walk)]).toEqual([20, 10]);
    expect(walkOf(NEEDS, samplesOf(2, 3), [])).toHaveLength(5);
  });

  it("after a walk with too few failed tasks are the failed ones scored since, mixed with as many passed ones", () => {
    const first = samplesOf(4, 16);
    const labels = Object.fromEntries(
      first.map(({ key }) => [key, { label: "solid", channel: "cli", at: "" }]),
    );
    expect(walkState(NEEDS, first, { labels })).toMatchObject({
      todo: [],
      over: true,
    });
    // Three tasks failed since, and thirty passed: three of each are asked for.
    const since = samplesOf(3, 30).map((sample) => ({
      ...sample,
      key: `later-${sample.key}`,
    }));
    const state = walkState(NEEDS, [...first, ...since], { labels });
    expect(state.over).toBe(false);
    expect([state.todo.length, failedIn(state.todo)]).toEqual([6, 3]);
    expect(state.later).toHaveLength(27);
  });
});

describe("labels of a person, one sample at a time", () => {
  useTempHome();

  it("records who gave a label and how, and gives every verdict back with the last label of the walk and none before", async () => {
    const { store, scorer } = await scored();
    const { todo } = walkState(scorer, labelSamples(store, scorer), {
      labels: {},
    });
    expect(todo).toHaveLength(20);
    let failedSeen = 0;
    for (const [at, sample] of todo.entries()) {
      // The person differs from the judge on two of the ten it failed.
      const differs = !sample.judge.passed && failedSeen < 2;
      if (!sample.judge.passed) failedSeen += 1;
      const said = recordLabel({
        store,
        scorer,
        key: sample.key,
        label: differs ? "solid" : sample.judge.label,
        actor: SAM,
        channel: "control-room",
        now: () => Date.parse("2026-03-01T10:00:00Z"),
      });
      expect(said).toMatchObject({ n: at + 1, left: 19 - at });
      if (at < 19) {
        // Nothing of the answer says what the judge said, and no count that changed does.
        expect(said.verdicts).toBeUndefined();
        expect(said.agreement).toBeUndefined();
        expect(existsSync(agreementFile(store.paths, scorer.slug))).toBe(false);
        continue;
      }
      expect(said.verdicts).toHaveLength(20);
      expect(said.verdicts?.filter(({ agrees }) => !agrees)).toHaveLength(2);
      expect(said.agreement).toMatchObject({
        failed: { n: 10, agreed: 8 },
        passed: { n: 10, agreed: 10 },
        validated: true,
      });
    }
    const [first] = todo;
    if (first === undefined) throw new Error("no sample");
    expect(readLabels(store.paths, scorer).labels[first.key]).toMatchObject({
      actor: SAM,
      channel: "control-room",
      at: "2026-03-01T10:00:00.000Z",
    });
    expect(scorerValidation(store.paths, scorer).validated).toBe(true);
    const stored: unknown = JSON.parse(
      readFileSync(labelsFile(store.paths, scorer.slug), "utf8"),
    );
    expect(stored).toMatchObject({
      schemaVersion: 1,
      slug: scorer.slug,
      rubricDigest: scorer.rubricDigest,
    });
    store.close();
  });

  it("refuses a label the scorer does not define and a sample the judge gave no verdict for, and writes nothing", async () => {
    const { store, scorer, tasks } = await scored();
    const key = `${tasks[0]}/task`;
    const known = labelSamples(store, scorer)[0];
    if (known === undefined) throw new Error("no sample");
    const give = (k: string, label: string) =>
      recordLabel({ store, scorer, key: k, label, channel: "control-room" });
    expect(() => give(known.key, "splendid")).toThrow(NoSuchLabelError);
    expect(() => give(`${key}/nothing`, "solid")).toThrow(NoSuchSampleError);
    expect(() => give("t-nothere/task", "solid")).toThrow(NoSuchSampleError);
    expect(existsSync(labelsFile(store.paths, scorer.slug))).toBe(false);
    store.close();
  });

  it("reads the labels of another rubric as none", async () => {
    const { store, scorer } = await scored();
    const known = labelSamples(store, scorer)[0];
    if (known === undefined) throw new Error("no sample");
    recordLabel({
      store,
      scorer,
      key: known.key,
      label: "solid",
      channel: "control-room",
    });
    expect(Object.keys(readLabels(store.paths, scorer).labels)).toEqual([
      known.key,
    ]);
    const edited = { ...scorer, rubricDigest: "0".repeat(64) };
    expect(readLabels(store.paths, edited).labels).toEqual({});
    store.close();
  });
});
