/**
 * This repository's own factory when its target branch is red: the automation `self-healing`, in a
 * copy of `factory/`, starts a task at the stage `mend`, and each answer takes
 * the way `factory.yaml` gives it. A local bare repository is the remote, a fake `gh` the forge,
 * and the scripted agent plays the turns; what `mend.mjs` does by itself is in
 * `test/factory/mend.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse, stringify } from "yaml";
import { z } from "zod";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { loadFactory } from "../../src/load/index.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  setupGh,
} from "../helpers/delivery.js";
import { createsPr, noPrThen } from "../helpers/fake-gh.js";
import { commitAt, mainIs, redAgain } from "../factory/mend-forge.js";
import {
  FACTORY,
  factoryCopy,
  landingGh,
  ownFactoryRules,
  ownFactoryStages,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, gateIdFrom, present, useTemp } from "./helpers.js";

const temp = useTemp("file");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const ROOT = dirname(fileURLToPath(new URL("../../factory", import.meta.url)));

/** What the stages `mend` and `land` run, as the task's worktree holds it. */
const SCRIPTS = Object.fromEntries(
  [
    "factory/land/direct.mjs",
    "factory/land/mend.mjs",
    "factory/land/queue.mjs",
    "factory/land/strategy.mjs",
    "factory/land/strategy.fix-first.mjs",
    "factory/land/strategy.revert-first.mjs",
    "factory/poll/main.mjs",
  ].map((path) => [path, readFileSync(join(ROOT, path), "utf8")]),
);
const SEED = {
  ...SCRIPTS,
  // The file the scripted delivery names as the one that carries the change.
  "src/exec/keep.ts": "export const keep = 1;\n",
};

const Yaml = z.looseObject({
  blueprint: z.looseObject({
    stages: z.record(
      z.string(),
      z.looseObject({
        "x-ofs": z
          .looseObject({
            run: z
              .looseObject({ env: z.record(z.string(), z.string()) })
              .optional(),
          })
          .optional(),
      }),
    ),
  }),
});

/** The copy with a fake check, and the key the runtime's own CLI would give. */
function mendingCopy(red: string, strategy: string): string {
  const root = factoryCopy(temp("factory"), join(temp("checks"), "log"));
  const file = join(root, "factory.yaml");
  const doc = Yaml.parse(parse(readFileSync(file, "utf8")));
  for (const name of ["mend", "mend_revert"]) {
    const env = present(
      doc.blueprint.stages[name]?.["x-ofs"]?.run?.env,
      `the environment of ${name}`,
    );
    env["LAND_CHECK"] =
      `node -e "process.exit(require('node:fs').existsSync('broken.txt')?1:0)"`;
    env["MEND_KEY"] = `${red}:test`;
    env["MEND_STRATEGY"] = strategy;
  }
  writeFileSync(file, stringify(doc));
  return root;
}

/** Starts the runner once before and once after the poll is due, until every task stopped. */
async function mended(strategy: string) {
  const home = temp("home");
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
    "ofs-runtime",
  );
  const green = git(remote, "rev-parse", "main");
  // Somebody's landing breaks main; the machine's checkout has not fetched it.
  const other = join(temp("other"), "work");
  git(temp("clone"), "clone", "-q", remote, other);
  writeFileSync(join(other, "broken.txt"), "x\n");
  git(other, "add", ".");
  git(other, "commit", "-q", "-m", "Greet louder");
  git(other, "push", "-q", "origin", "main");
  const red = git(remote, "rev-parse", "main");

  const factory = mendingCopy(red, strategy);
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(
    temp("gh"),
    home,
    landingGh([
      mainIs([{ oid: red, checks: [{ how: "FAILURE" }] }]),
      ...redAgain(red),
      commitAt(green, [{}]),
      ...noPrThen(42, PR_URL),
      createsPr(PR_URL),
    ]),
  );
  const drivers = fakeDrivers([
    // The implementer first does what the stage `mend` tells it to, as its prompt has it.
    {
      kind: "stage",
      stage: "implement",
      reply: (turn) => {
        const [, tip] = present(
          /git merge --no-ff --no-commit ([0-9a-f]{40})/.exec(turn.prompt) ??
            undefined,
          "the merge in the implementer's prompt",
        );
        git(turn.cwd, "merge", "--no-ff", "--no-commit", present(tip, "a tip"));
        return reply.done(
          { summary: "mended it" },
          { files: { "broken.txt": "mended\n" } },
        );
      },
    },
    // The review answers both criteria the watch gives its tasks.
    {
      kind: "stage",
      stage: "review",
      reply: reply.done({
        verdict: "approved",
        criteria: ["AC1", "AC2"].map((id) => ({
          id,
          met: true,
          evidence: "scripted",
        })),
        findings: [],
      }),
    },
    ...ownFactoryRules(PR_URL, () => ({ "broken.txt": "mended\n" })),
  ]);
  let now = Date.parse("2026-12-23T10:01:00Z");
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
    runtime: { now: () => now, pollMs: 1 },
  };
  await cli(["start", "--drain"], opts);
  now = Date.parse("2026-12-23T10:10:10Z");
  const polled = await cli(["start", "--drain"], opts);
  const said = polled.out + polled.err;
  const taskId = present(
    new RegExp(`started (t-[a-z0-9]+) \\(${red}:test\\)`).exec(said)?.[1],
    `a started task in:\n${said}`,
  );
  const events = (): OfsEvent[] => {
    const store = Store.open(
      { name: "ofs-runtime", root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return readTaskLog(store, taskId);
    } finally {
      store.close();
    }
  };
  return {
    red,
    remote,
    stages: () =>
      events().flatMap((e) =>
        e.type === "stage.started" ? [e.stage ?? ""] : [],
      ),
    gates: () =>
      events().flatMap((e) =>
        e.type === "gate.opened" ? [e.payload.gate] : [],
      ),
    why: () => said + JSON.stringify(events().at(-1)),
    pushed: () => {
      const branch = present(
        git(remote, "for-each-ref", "--format=%(refname)", "refs/heads/ofs")
          .split("\n")
          .find((ref) => ref !== ""),
        "the task's branch on the remote",
      );
      return (format: string) =>
        git(remote, "log", "-1", `--format=${format}`, branch);
    },
    /** Cancels the task, fetches, and runs the runner again: whether it calls the work landed. */
    resolvedAfterCancel: async () => {
      const cancelled = await cli(["cancel", taskId], opts);
      expect(cancelled.code, cancelled.out + cancelled.err).toBe(0);
      git(checkout, "fetch", "-q", "origin");
      expect(git(checkout, "rev-parse", "refs/remotes/origin/main")).toBe(red);
      await cli(["start", "--drain"], opts);
      return events().some((e) => e.type === "task.resolved");
    },
    answer: async (choice: string) => {
      const gates = await cli(["gates"], opts);
      const answered = await cli(
        ["answer", gateIdFrom(gates.out), choice],
        opts,
      );
      expect(answered.code, answered.out + answered.err).toBe(0);
    },
  };
}

describe.concurrent("factory/ when main is red", () => {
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

  it("is not called landed when it is cancelled at the mend gate while main is still red", async () => {
    const asked = await mended("strategy.mjs");
    expect(asked.gates(), asked.why()).toEqual(["mend"]);
    expect(await asked.resolvedAfterCancel()).toBe(false);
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
    // A revert that is cancelled while main is still red is not called landed either.
    expect(reverted.gates()).toEqual(["mend", "ship"]);
    expect(await reverted.resolvedAfterCancel()).toBe(false);
  });

  it("stops at the gate when the person says so", async () => {
    const left = await mended("strategy.mjs");
    await left.answer("stop");
    expect(left.stages()).toEqual(["mend"]);
  });
});
