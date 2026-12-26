// @module-tag protection
/**
 * This repository's own factory when its target branch is red and an earlier commit proves the
 * revert, or does not: which checks run, whether the `ship` gate opens, and what a landing that
 * finds main moved leads to. The setup is `own-factory-mend-kit.ts`; the other answers of the stage
 * `mend` are in `own-factory-mend.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  setupGh,
} from "../helpers/delivery.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import { ownCriteriaFile, ownFactoryRules } from "./own-factory-yaml.js";
import { cli, fakeDrivers, gateIdFrom } from "./helpers.js";
import {
  mended,
  mendingCopy,
  type Meanwhile,
  PR_URL,
  SEED,
  temp,
} from "./own-factory-mend-kit.js";

describe(
  "factory/ when an earlier commit proves the revert, or does not",
  BESIDE,
  () => {
    it("lands a proven revert without a check and without asking anyone", async () => {
      const task = await mended("strategy.revert-first.mjs", {
        proven: "land",
      });
      expect(task.stages(), task.why()).toEqual([
        "mend",
        "deliver",
        "ship_note",
        "ship",
        "land",
      ]);
      expect(task.gates()).toEqual([]);
      expect(task.completed(), task.why()).toBe(true);
      expect(task.checksRun()).toBe(0);
      const tree = (at: string) =>
        git(task.remote, "rev-parse", `${at}^{tree}`);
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
        ["implement", "review", "pages_changed", "deliver"],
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
          "ship_note",
          "ship",
          "land",
          ...again,
          "ship_note",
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
      expect(task.stages(), task.why()).toEqual([
        "mend",
        "deliver",
        "ship_note",
        "ship",
      ]);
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
        [
          "register",
          root,
          "--checkout",
          `gigabrain-os/ofs-runtime=${checkout}`,
        ],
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
      // The gate is open, and the delivery ran its check.
      expect(gateIdFrom(run.out), run.out + run.err).toBeTruthy();
      expect(readFileSync(checks, "utf8")).toBe("ran\n");
    });

    it("checks a revert nothing proves once, asks, and lands it on that check", async () => {
      const task = await mended("strategy.revert-first.mjs", {
        proven: "land",
        buried: true,
      });
      expect(task.stages(), task.why()).toEqual([
        "mend",
        "deliver",
        "ship_note",
        "ship",
      ]);
      expect(task.gates()).toEqual(["ship"]);
      await task.answer("ship");
      expect(task.completed(), task.why()).toBe(true);
      expect(task.checksRun()).toBe(1);
      expect(git(task.remote, "log", "-1", "--format=%s", "main")).toBe(
        "Add greet() (#42)",
      );
    });
  },
);
