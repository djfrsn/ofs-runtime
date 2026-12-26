/**
 * This repository's own factory when its target branch is red: the automation `self-healing`, in a
 * copy of `factory/`, starts a task at the stage `mend`, and each answer takes
 * the way `factory.yaml` gives it. A local bare repository is the remote, a fake `gh` the forge,
 * and the scripted agent plays the turns (`own-factory-mend-kit.ts`); what `mend.mjs` does by itself
 * is in `test/factory/mend.test.ts`. What an earlier commit proves is in
 * `own-factory-mend-proof.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { loadFactory } from "../../src/load/index.js";
import { git } from "../helpers/delivery.js";
import { FACTORY, ownFactoryStages } from "./own-factory-yaml.js";
import { mended } from "./own-factory-mend-kit.js";

describe("factory/ when main is red", BESIDE, () => {
  it("watches main, entering at the stage mend, and reverts first", async () => {
    const { loaded } = await loadFactory(FACTORY);
    expect(loaded?.automations["self-healing"]?.data).toMatchObject({
      enabled: true,
      stage: "mend",
      "x-ofs": { poll: { run: "node poll/main.mjs" } },
    });
    expect(ownFactoryStages()["mend"]?.["x-ofs"]?.run?.env).toMatchObject({
      MEND_STRATEGY: "strategy.revert-first.mjs",
    });
  });

  it("delivers a revert to the ship gate, without a turn of the implementer", async () => {
    const task = await mended("strategy.revert-first.mjs");
    expect(task.stages(), task.why()).toEqual([
      "mend",
      "deliver",
      "ship_note",
      "ship",
    ]);
    expect(task.gates()).toEqual(["ship"]);
    const pushed = task.pushed();
    expect(pushed("%s")).toBe('Revert "Greet louder"');
    expect(pushed("%P")).toBe(task.red);
    // Nothing reached main: that is the landing's, after the gate.
    expect(git(task.remote, "rev-parse", "main")).toBe(task.red);
    await task.answer("ship");
    expect(task.stages().at(-1)).toBe("land");
  });

  it("sends a fix through the implementer, the review and the delivery", async () => {
    const task = await mended("strategy.fix-first.mjs");
    expect(task.stages(), task.why()).toEqual([
      "mend",
      "implement",
      "review",
      "pages_changed",
      "deliver",
      "ship_note",
      "ship",
    ]);
    // The checkout had not fetched the red commit; the task starts from it, as `base: main` says.
    expect(task.pushed()("%P")).toBe(task.red);
  });

  it("is not called landed when it is cancelled while main is still red", async () => {
    const asked = await mended("strategy.mjs");
    expect(asked.gates(), asked.why()).toEqual(["mend"]);
    expect(await asked.resolvedAfterCancel()).toBe(false);

    const reverted = await mended("strategy.revert-first.mjs");
    expect(reverted.gates(), reverted.why()).toEqual(["ship"]);
    expect(await reverted.resolvedAfterCancel()).toBe(false);
  });

  it("asks at the gate when the strategy asks, and does what the person answers", async () => {
    const reverted = await mended("strategy.mjs");
    expect(reverted.stages(), reverted.why()).toEqual(["mend"]);
    expect(reverted.gates()).toEqual(["mend"]);
    await reverted.answer("revert");
    expect(reverted.stages(), reverted.why()).toEqual([
      "mend",
      "mend_revert",
      "deliver",
      "ship_note",
      "ship",
    ]);
    expect(reverted.pushed()("%s")).toBe('Revert "Greet louder"');

    const left = await mended("strategy.mjs");
    await left.answer("stop");
    expect(left.stages()).toEqual(["mend"]);
  });
});
