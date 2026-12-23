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
import { labelSamples, readLabels, walkOf } from "../../src/measure/labels.js";
import { useTempHome } from "../exec/helpers.js";
import { loadBenchFactory } from "./helpers.js";
import { completedTasks } from "./scorer-setup.js";

const SAM = { kind: "person", name: "sam", via: "control-room" } as const;

/** Twenty tasks of the bench factory, the judge calling every fourth one `wrong`. */
async function scored() {
  const factory = await loadBenchFactory();
  const store = Store.open(factory);
  const tasks = await completedTasks(factory, store, 20);
  const wrong = new Set(tasks.filter((_, at) => at % 4 === 0));
  const judge = new FakeAgent((turn) => ({
    result: {
      label: wrong.has(turn.taskId) ? "wrong" : "solid",
      reason: "as scripted",
    },
  }));
  for (const id of tasks)
    await scoreTask({ factory, store, taskId: id, driver: judge });
  return { store, scorer: findScorer(factory, "change-quality"), tasks, wrong };
}

describe("labels of a person, one sample at a time", () => {
  useTempHome();

  it("asks for as many samples as the validation needs, both kinds among them, in an order that is the same on every reading", async () => {
    const { store, scorer } = await scored();
    const samples = labelSamples(store, scorer);
    expect(samples).toHaveLength(20);
    const few = { ...scorer, validation: { minSamples: 8, minAgreement: 0.8 } };
    const walk = walkOf(few, samples, new Set());
    expect(walk).toHaveLength(8);
    // Five verdicts failed: four of them are asked for, half of the eight.
    expect(walk.filter((s) => !s.judge.passed)).toHaveLength(4);
    expect(walkOf(few, samples.toReversed(), new Set())).toEqual(walk);
    // A sample that has a label stays in the walk, whatever the choice would be without it.
    const outside = samples.find((s) => !walk.includes(s));
    expect(outside).toBeDefined();
    if (outside === undefined) return;
    const again = walkOf(few, samples, new Set([outside.key]));
    expect(again.map((s) => s.key)).toContain(outside.key);
    expect(again).toHaveLength(8);
    store.close();
  });

  it("records who gave a label and how, gives the verdict back, and writes the agreement record at the number the scorer asks for", async () => {
    const { store, scorer } = await scored();
    const walk = walkOf(scorer, labelSamples(store, scorer), new Set());
    const [first, ...rest] = walk;
    if (first === undefined) throw new Error("no sample");
    const one = recordLabel({
      store,
      scorer,
      key: first.key,
      label: first.judge.label,
      actor: SAM,
      channel: "control-room",
      now: () => Date.parse("2026-03-01T10:00:00Z"),
    });
    expect(one.sample.judge).toEqual(first.judge);
    expect(one.n).toBe(1);
    expect(one.agreement).toBeUndefined();
    expect(existsSync(agreementFile(store.paths, scorer.slug))).toBe(false);
    expect(readLabels(store.paths, scorer).labels[first.key]).toEqual({
      label: first.judge.label,
      actor: SAM,
      channel: "control-room",
      at: "2026-03-01T10:00:00.000Z",
    });
    // The person differs from the judge on four of the others, and agrees on the rest.
    let last = one;
    for (const [at, sample] of rest.entries())
      last = recordLabel({
        store,
        scorer,
        key: sample.key,
        label:
          at >= 4
            ? sample.judge.label
            : sample.judge.label === "solid"
              ? "wrong"
              : "solid",
        actor: SAM,
        channel: "control-room",
      });
    expect(last.n).toBe(20);
    expect(last.agreement).toMatchObject({ n: 20, agreement: 0.8 });
    expect(scorerValidation(store.paths, scorer)).toMatchObject({
      validated: true,
    });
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
