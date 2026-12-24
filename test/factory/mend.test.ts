/**
 * What `factory/land/mend.mjs` does about the one commit that broke the target branch, on real
 * repositories: the revert on the task's branch, when it becomes a fix, a person's answer, and a
 * run that was stopped. How the commit is found is in `mend-facts.test.ts`.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appears, git } from "./direct-repos.js";
import { commitAt, redAgain } from "./mend-forge.js";
import {
  makeMending,
  type Mending,
  REVERT,
  SCRIPT,
  STRATEGIES,
} from "./mend-setup.js";

let m: Mending;
beforeEach(() => {
  m = makeMending();
});
afterEach(() => {
  m.cleanUp();
});

describe("mend.mjs, when the strategy says revert", () => {
  it("leaves a revert that passes the check on the task's branch", () => {
    const red = m.broken();

    const r = m.run(red, REVERT);

    expect(r.code, r.err).toBe(0);
    expect(r.result).toBe("revert");
    expect(r.commit).toBe(m.head());
    expect(git(m.tree, "rev-parse", "HEAD^")).toBe(red);
    expect(git(m.tree, "status", "--porcelain")).toBe("");
    expect(git(m.tree, "log", "-1", "--format=%B")).toBe(
      [
        'Revert "Greet louder"',
        "",
        `This reverts commit ${red}.`,
        "",
        `The required check "test" failed on main at ${red}.`,
        "",
        "Reverts-Task: t-abc123",
      ].join("\n"),
    );
    // The fake check ran once for the whole of it, and passes on the branch.
    expect(m.checksRun()).toBe(1);
    expect(spawnSync(m.command, { cwd: m.tree, shell: true }).status).toBe(0);
    expect(r.facts).toMatchObject({
      target: "main",
      red,
      tip: red,
      check: "test",
      jobs: ["linux-tests: Tests"],
      rerun: "failed again",
      found: "the only suspect",
      suspect: {
        sha: red,
        title: "Greet louder",
        author: "ofs-test",
        files: ["broken.txt"],
        task: "t-abc123",
      },
      revert: { applies: true, passes: true },
      landedAfter: [],
    });
    expect(r.landings).toContain("landings are not held: LAND_BY is queue");
    // Nothing was pushed, and nothing of the run is left.
    expect(m.at.tip()).toBe(red);
    expect(m.leftovers()).toEqual([]);
  });

  it("run a second time after a stop, keeps the revert it left", () => {
    const red = m.broken();
    const first = m.run(red, REVERT);
    const second = m.run(red, REVERT);
    expect(second.code, second.err).toBe(0);
    expect(second.commit).toBe(first.commit);
    expect(git(m.tree, "rev-list", "--count", `${red}..HEAD`)).toBe("1");
  });

  // Windows has no signal a program can answer: a stopped command is killed there.
  it.skipIf(process.platform === "win32")(
    "stopped in the middle of its check, ends the check and leaves nothing behind",
    async () => {
      const red = m.broken();
      const before = m.head();
      const file = join(m.dir, "stopped.json");
      writeFileSync(file, "");
      const slow = `require("node:fs").writeFileSync(${JSON.stringify(m.checks)}, "ran"); setInterval(() => {}, 1000);`;
      const child = spawn(process.execPath, [SCRIPT], {
        cwd: m.tree,
        env: {
          ...m.given(red, file),
          LAND_CHECK: `node "${m.at.checkFile("slow.cjs", slow)}"`,
        },
        stdio: "ignore",
      });
      const ended = once(child, "exit");
      await appears(m.checks);
      child.kill("SIGTERM");
      expect((await ended)[0]).toBe(1);
      // Not read as a check that failed: no outcome, and the branch is where it was.
      expect(readFileSync(file, "utf8")).toBe("");
      expect(m.head()).toBe(before);
      expect(m.leftovers()).toEqual([]);
      const again = m.run(red, REVERT);
      expect(again.result, again.err).toBe("revert");
    },
  );

  it("answers fix when the revert does not apply cleanly", () => {
    const red = m.breaks();
    const tip = m.land("Change it again", { "broken.txt": "y\n" });
    m.gh.script([
      ...redAgain(red),
      commitAt(tip, [{ how: "FAILURE" }]),
      commitAt(m.green, [{}]),
    ]);
    const r = m.run(red, REVERT);
    expect(r.result, r.err).toBe("fix");
    expect(r.reason).toContain("git revert does not apply cleanly");
    expect(r.facts?.revert).toMatchObject({ applies: false, passes: null });
    expect(r.facts?.landedAfter).toEqual([
      { sha: tip, title: "Change it again" },
    ]);
    // No revert is left, and the implementer finds the target as it is.
    expect(m.head()).toBe(tip);
    expect(m.checksRun()).toBe(0);
    expect(m.leftovers()).toEqual([]);
  });

  it("answers fix when the check still fails with the revert", () => {
    const red = m.land("Break one thing", { "other.txt": "o\n" });
    const tip = m.land("Break it more", { "broken.txt": "x\n" });
    m.gh.script([
      ...redAgain(red),
      commitAt(tip, [{ how: "FAILURE" }]),
      commitAt(m.green, [{}]),
    ]);
    const r = m.run(red, REVERT);
    expect(r.result, r.err).toBe("fix");
    expect(r.reason).toContain("the check failed with the revert");
    expect(r.reason).toContain("greeting.test: broken");
    expect(r.facts?.revert).toMatchObject({ applies: true, passes: false });
    expect(m.head()).toBe(tip);
  });
});

describe("mend.mjs, when a person is asked", () => {
  it("asks as shipped, with the branch brought to the broken target for whoever fixes it", () => {
    const red = m.broken();
    const r = m.run(red);
    expect(r).toMatchObject({
      code: 0,
      result: "ask",
      reason: "the strategy answered ask",
    });
    expect(m.head()).toBe(red);
    // The gate's condition opens for `ask` and not for any other result.
    expect(m.run(red, {}, ["asks"]).code).toBe(0);
    expect(m.run(red, { MEND_STRATEGY: STRATEGIES.fix }).result).toBe("fix");
    expect(m.run(red, {}, ["asks"]).code).toBe(1);
  });

  it("does the revert the person asked for, and checks it again only when main moved", () => {
    const red = m.broken();
    const asked = m.run(red);
    const facts = JSON.stringify(asked.facts);
    const same = m.run(red, { MEND_FACTS: facts }, ["revert"]);
    expect(same, same.err).toMatchObject({ code: 0, result: "revert" });
    expect(m.checksRun()).toBe(1);

    git(m.tree, "reset", "-q", "--hard", red);
    const tip = m.land("Add a file", { "other.txt": "o\n" });
    const moved = m.run(red, { MEND_FACTS: facts }, ["revert"]);
    expect(moved.result, moved.err).toBe("revert");
    expect(git(m.tree, "rev-parse", "HEAD^")).toBe(tip);
    expect(m.checksRun()).toBe(2);
  });

  it.each([
    ["exits non-zero", 'console.log("revert"); process.exitCode = 3', "code 3"],
    ["prints another word", 'console.log("revert it")', 'printed "revert it"'],
    [
      "outlives its limit",
      'console.log("revert"); setInterval(() => {}, 1000)',
      "did not answer within 1 seconds",
    ],
  ])("asks when the strategy %s", (_, body, why) => {
    const red = m.broken();
    const r = m.run(red, {
      MEND_STRATEGY: m.at.checkFile("strategy.mjs", body),
      MEND_STRATEGY_TIMEOUT_SECONDS: body.includes("setInterval") ? "1" : "60",
    });
    expect(r.result, r.err).toBe("ask");
    expect(r.reason).toContain(why);
    expect(m.head()).toBe(red);
  });
});
