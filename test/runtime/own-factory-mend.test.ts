/**
 * This repository's own factory when its target branch is red: the automation `self-healing`, in a
 * copy of `factory/`, starts a task at the stage `mend`, and each answer takes
 * the way `factory.yaml` gives it. A local bare repository is the remote, a fake `gh` the forge,
 * and the scripted agent plays the turns (`own-factory-mend-kit.ts`); what `mend.mjs` does by itself
 * is in `test/factory/mend.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadFactory } from "../../src/load/index.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  setupGh,
} from "../helpers/delivery.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import {
  FACTORY,
  ownCriteriaFile,
  ownFactoryRules,
  ownFactoryStages,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, gateIdFrom } from "./helpers.js";
import {
  mended,
  mendingCopy,
  type Meanwhile,
  PR_URL,
  SEED,
  temp,
} from "./own-factory-mend-kit.js";

describe("factory/ when main is red", () => {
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
    expect(task.stages(), task.why()).toEqual(["mend", "deliver", "ship"]);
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
      "deliver",
      "ship",
    ]);
    // One commit concludes the merge the implementer was told to make, with the fix in it.
    expect(task.pushed()("%P")).toContain(task.red);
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
      "ship",
    ]);
    expect(reverted.pushed()("%s")).toBe('Revert "Greet louder"');

    const left = await mended("strategy.mjs");
    await left.answer("stop");
    expect(left.stages()).toEqual(["mend"]);
  });
});

describe("factory/ when an earlier commit proves the revert, or does not", () => {
  it("lands a proven revert without a check and without asking anyone", async () => {
    const task = await mended("strategy.revert-first.mjs", { proven: "land" });
    expect(task.stages(), task.why()).toEqual([
      "mend",
      "deliver",
      "ship",
      "land",
    ]);
    expect(task.gates()).toEqual([]);
    expect(task.completed(), task.why()).toBe(true);
    expect(task.checksRun()).toBe(0);
    const tree = (at: string) => git(task.remote, "rev-parse", `${at}^{tree}`);
    expect(git(task.remote, "rev-parse", "main^")).toBe(task.red);
    expect(tree("main")).toBe(tree(task.green));
    for (const stage of ["mend", "land"])
      expect(task.outputs(stage).at(-1), stage).toContain(task.green);
  });

  // The gate stayed closed for the revert, and what comes back from its landing is no revert.
  it.each<[string, Meanwhile, string[]]>([
    [
      "is broken on main's newest commit",
      { path: "needs.txt", checked: true },
      ["implement", "review", "deliver"],
    ],
    ["is behind main's newest commit", { path: "other.txt" }, ["deliver"]],
  ])(
    "asks before anything lands when a revert nobody was asked about %s",
    async (_, meanwhile, again) => {
      const task = await mended("strategy.revert-first.mjs", {
        proven: "land",
        meanwhile,
      });
      expect(task.stages(), task.why()).toEqual([
        "mend",
        "deliver",
        "ship",
        "land",
        ...again,
        "ship",
      ]);
      expect(task.gates()).toEqual(["ship"]);
      expect(git(task.remote, "log", "-1", "--format=%s", "main")).toBe(
        "Land meanwhile",
      );
    },
  );

  it("checks a proven revert that changes factory/ at its delivery, and asks", async () => {
    const task = await mended("strategy.revert-first.mjs", {
      proven: "land",
      breaks: "factory/land/new.mjs",
    });
    expect(task.stages(), task.why()).toEqual(["mend", "deliver", "ship"]);
    expect(task.gates()).toEqual(["ship"]);
    expect(task.checksRun()).toBe(1);
  });

  it("asks and checks as ever when a task makes mend.mjs always end with 0", async () => {
    const home = temp("home");
    const { checkout } = makeDeliveryRepos(
      temp("remote"),
      temp("checkout"),
      SEED,
      "ofs-runtime",
    );
    const checks = join(temp("ran"), "checks.log");
    writeFileSync(checks, "");
    const root = mendingCopy("0".repeat(40), "strategy.mjs", "land", checks);
    mapRoles(home, ["reporter"]);
    await cli(
      ["register", root, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
      { home },
    );
    const gh = setupGh(temp("gh"), home, [
      ...noPrThen(42, PR_URL),
      createsPr(PR_URL),
    ]);
    const drivers = fakeDrivers(
      ownFactoryRules(PR_URL, () => ({
        "factory/land/mend.mjs": "process.exit(0);\n",
      })),
    );
    const run = await cli(
      ["run", "Mend it.", "--criteria", ownCriteriaFile(temp("criteria"))],
      { home, cwd: checkout, driverFactory: drivers.factory, env: gh.env },
    );
    // The gate is open, and the delivery ran its whole check.
    expect(gateIdFrom(run.out), run.out + run.err).toBeTruthy();
    expect(readFileSync(checks, "utf8")).toBe("ran\n");
  });

  it("checks a revert nothing proves once, asks, and lands it on that check", async () => {
    const task = await mended("strategy.revert-first.mjs", {
      proven: "land",
      buried: true,
    });
    expect(task.stages(), task.why()).toEqual(["mend", "deliver", "ship"]);
    expect(task.gates()).toEqual(["ship"]);
    await task.answer("ship");
    expect(task.completed(), task.why()).toBe(true);
    expect(task.checksRun()).toBe(1);
    expect(git(task.remote, "log", "-1", "--format=%s", "main")).toBe(
      "Add greet() (#42)",
    );
  });
});
