import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import {
  agreementFile,
  cohensKappa,
  computeAgreement,
  findScorer,
  readHumanLabels,
  scorerValidation,
  scoreTask,
  writeAgreement,
} from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import { defined, loadBenchFactory } from "./helpers.js";
import { completedTasks } from "./scorer-setup.js";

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
    const extra = defined((await completedTasks(factory, store, 1))[0]);
    const scored = await scoreTask({
      factory,
      store,
      taskId: extra,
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
          taskId: defined(tasks[0]),
          driver: judge,
        })
      )[0],
    ).toMatchObject({ status: "scored", validated: false });
    store.close();
  });

  it("rejects labels the scorer does not define and accepts <task>/<target> keys", async () => {
    const factory = await loadBenchFactory();
    const store = Store.open(factory);
    const id = defined((await completedTasks(factory, store, 1))[0]);
    await scoreTask({
      factory,
      store,
      taskId: id,
      driver: new FakeAgent(() => ({
        result: { label: "wrong", reason: "no" },
      })),
    });
    const scorer = findScorer(factory, "change-quality");
    expect(() =>
      computeAgreement({ store, scorer, human: { [id]: "great" } }),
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

describe("a scorer validated before the judge read the change", () => {
  useTempHome();

  it("is not validated now", async () => {
    const factory = await loadBenchFactory();
    const store = Store.open(factory);
    const scorer = findScorer(factory, "change-quality");
    const now = {
      ...computeAgreement({ store, scorer, human: {} }),
      n: 20,
      agreement: 1,
      validated: true,
    };
    writeAgreement(store.paths, now);
    expect(scorerValidation(store.paths, scorer).validated).toBe(true);
    // Such a record names the digest of the rubric and the labels alone, and no `judgeReads`.
    const { judgeReads: _reads, ...before } = now;
    writeAgreement(store.paths, { ...before, rubricDigest: scorer.textDigest });
    expect(scorerValidation(store.paths, scorer)).toMatchObject({
      validated: false,
      reason: "what the judge reads changed since the agreement record",
    });
    store.close();
  });
});
