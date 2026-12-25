import { describe, expect, it } from "vitest";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import {
  cohensKappa,
  computeAgreement,
  findScorer,
  scorerValidation,
  scoreTask,
  writeAgreement,
} from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import { defined, loadBenchFactory } from "./helpers.js";
import { completedTasks } from "./scorer-setup.js";

describe("scorer agreement", () => {
  useTempHome();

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
      failed: { n: 10, agreed: 10 },
      passed: { n: 10, agreed: 10 },
      models: [{ model: "claude-haiku-4-5", n: 20 }],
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
