// @module-tag protection
/**
 * What `factory/land/mend.mjs` does about the one commit that broke the target branch, on real
 * repositories: the revert on the task's branch, when it becomes a fix, a person's answer, and a
 * run that was stopped. How the commit is found is in `mend-facts.test.ts`.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { appears, git } from "./direct-repos.js";
import { commitAt, redAgain, requires } from "./mend-forge.js";
import { it, REVERT, SCRIPT, STRATEGIES } from "./mend-setup.js";

describe("mend.mjs, when the strategy says revert", BESIDE, () => {
  it("leaves a revert with the tree of a green commit on the task's branch, without a check", async ({
    m,
  }) => {
    const red = m.broken();

    const r = await m.run(red, REVERT);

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
    // No check ran for it, and the fake one passes on the branch.
    expect(m.checksRun()).toBe(0);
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
      revert: { applies: true, passes: true, provenBy: m.green },
      landedAfter: [],
    });
    expect(r.landings).toContain("landings are not held: LAND_BY is queue");
    // Nothing was pushed, and nothing of the run is left.
    expect(m.at.tip()).toBe(red);
    expect(m.leftovers()).toEqual([]);
  });

  it("run a second time after a stop, keeps the revert it left", async ({
    m,
  }) => {
    const red = m.broken();
    const first = await m.run(red, REVERT);
    const second = await m.run(red, REVERT);
    expect(second.code, second.err).toBe(0);
    expect(second.commit).toBe(first.commit);
    expect(git(m.tree, "rev-list", "--count", `${red}..HEAD`)).toBe("1");
  });

  // Windows has no signal a program can answer: a stopped command is killed there.
  it.skipIf(process.platform === "win32")(
    "stopped in the middle of its check, ends the check and leaves nothing behind",
    async ({ m }) => {
      const { red } = m.buried();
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
      const again = await m.run(red, REVERT);
      expect(again.result, again.err).toBe("revert");
    },
  );

  it("answers fix when the revert does not apply cleanly", async ({ m }) => {
    const red = m.breaks();
    const tip = m.land("Change it again", { "broken.txt": "y\n" });
    m.gh.script([
      ...redAgain(red),
      commitAt(tip, [{ how: "FAILURE" }]),
      commitAt(m.green, [{}]),
    ]);
    const r = await m.run(red, REVERT);
    expect(r.result, r.err).toBe("fix");
    expect(r.reason).toContain("git revert does not apply cleanly");
    expect(r.facts?.revert).toMatchObject({ applies: false, passes: null });
    expect(r.facts?.landedAfter).toEqual([
      { sha: tip, title: "Change it again" },
    ]);
    // No revert is left. The branch stays without commits, which is what tells the runtime that
    // nothing landed, and the implementer is told how to get the breakage.
    expect(m.head()).toBe(m.green);
    expect(r.start).toContain(`git merge --no-ff --no-commit ${tip}`);
    expect(m.checksRun()).toBe(0);
    expect(m.leftovers()).toEqual([]);
  });

  it("answers fix when the check still fails with the revert", async ({
    m,
  }) => {
    const red = m.land("Break one thing", { "other.txt": "o\n" });
    const tip = m.land("Break it more", { "broken.txt": "x\n" });
    m.gh.script([
      ...redAgain(red),
      commitAt(tip, [{ how: "FAILURE" }]),
      commitAt(m.green, [{}]),
    ]);
    const r = await m.run(red, REVERT);
    expect(r.result, r.err).toBe("fix");
    expect(r.reason).toContain("the check failed with the revert");
    expect(r.reason).toContain("greeting.test: broken");
    expect(r.facts?.revert).toMatchObject({ applies: true, passes: false });
    expect(m.head()).toBe(m.green);
  });
});

describe("mend.mjs and what is around the revert", BESIDE, () => {
  it("brings the checkout's record of main up to the commit it reverts on", async ({
    m,
  }) => {
    const red = m.broken();
    // The checkout has not fetched since the breakage.
    const known = "refs/remotes/origin/main";
    git(m.at.work, "update-ref", known, m.green);
    expect((await m.run(red, REVERT)).result).toBe("revert");
    expect(git(m.at.work, "rev-parse", known)).toBe(red);
  });

  it("does not put the revert on a branch with commits of its own, and says what is left to do", async ({
    m,
  }) => {
    const red = m.broken();
    writeFileSync(join(m.tree, "own.txt"), "o\n");
    git(m.tree, "add", ".");
    git(m.tree, "commit", "-q", "-m", "Own work");
    const own = m.head();
    const r = await m.run(red, REVERT);
    expect(r.code).toBe(1);
    expect(r.err).toContain(`revert ${red} by hand`);
    expect(r.err).toContain("the watch starts no second task");
    expect(m.head()).toBe(own);
  });

  it("keeps its own settings from the check it runs", async ({ m }) => {
    const { red } = m.buried();
    const body = `process.exit(Object.keys(process.env).some((n) => /^(LAND|MEND)_/.test(n)) ? 1 : 0);`;
    const r = await m.run(red, {
      ...REVERT,
      LAND_CHECK: `node "${m.at.checkFile("env.cjs", body)}"`,
    });
    expect(r.result, r.reason).toBe("revert");
  });

  it.for<[string, string | undefined]>([
    ["Fold the t-shirts page", undefined],
    ["Greet louder (task t-abc123)", "t-abc123"],
    ["Merge ofs/fix-t-shirts-t-abc123", "t-abc123"],
    // The line that names the task counts before a mention of another one.
    ["Louder, after task t-def456\n\nofs-task: t-abc123", "t-abc123"],
    ["Louder, after task t-def456\n\nOFS-Task: t-abc123", "t-abc123"],
    ["Louder, after task t-def456\n\ntask: t-abc123", "t-abc123"],
  ])(
    "reads the task of the commit from its message: %s",
    async ([message, task], { m }) => {
      const red = m.land(message, { "broken.txt": "x\n" });
      m.gh.script([...redAgain(red), commitAt(m.green, [{}])]);
      expect((await m.run(red)).facts?.suspect?.task).toBe(task);
    },
  );
});

describe("mend.mjs, when a person is asked", BESIDE, () => {
  it("asks as shipped, naming the commit and the state of its revert first", async ({
    m,
  }) => {
    const red = m.broken();
    const r = await m.run(red);
    expect(r).toMatchObject({
      code: 0,
      result: "ask",
      reason: `the strategy answered ask; the commit is ${red.slice(0, 12)} "Greet louder"; its revert applies and passes the check`,
    });
    // The branch is where it was, and whoever fixes it is told how to get the breakage.
    expect(m.head()).toBe(m.green);
    expect(r.start).toContain(`git merge --no-ff --no-commit ${red}`);
    // The gate's condition opens for `ask` and not for any other result.
    expect((await m.run(red, {}, ["asks"])).code).toBe(0);
    expect((await m.run(red, { MEND_STRATEGY: STRATEGIES.fix })).result).toBe(
      "fix",
    );
    expect((await m.run(red, {}, ["asks"])).code).toBe(1);
  });

  it("does the revert the person asked for, and checks it only when main moved", async ({
    m,
  }) => {
    const red = m.broken();
    const asked = await m.run(red);
    const facts = JSON.stringify(asked.facts);
    const same = await m.run(red, { MEND_FACTS: facts }, ["revert"]);
    expect(same, same.err).toMatchObject({ code: 0, result: "revert" });
    expect(m.checksRun()).toBe(0);

    git(m.tree, "reset", "-q", "--hard", m.green);
    const tip = m.land("Add a file", { "other.txt": "o\n" });
    m.gh.script([requires(), commitAt(tip, [{ how: "FAILURE" }])]);
    const moved = await m.run(red, { MEND_FACTS: facts }, ["revert"]);
    expect(moved.result, moved.err).toBe("revert");
    expect(git(m.tree, "rev-parse", "HEAD^")).toBe(tip);
    expect(m.checksRun()).toBe(1);
  });

  it("reverts nothing when main is green by the time the person answers revert", async ({
    m,
  }) => {
    const red = m.broken();
    const facts = JSON.stringify((await m.run(red)).facts);
    const tip = m.land("Mend it", { "broken.txt": null });
    m.gh.script([requires(), commitAt(tip, [{}])]);
    const r = await m.run(red, { MEND_FACTS: facts }, ["revert"]);
    expect(r.result, r.err).toBe("green");
    expect(m.head()).toBe(m.green);
    expect(m.checksRun()).toBe(0);
  });

  it.for<[string, string, string]>([
    ["exits non-zero", 'console.log("revert"); process.exitCode = 3', "code 3"],
    ["prints another word", 'console.log("revert it")', 'printed "revert it"'],
    [
      "outlives its limit",
      'console.log("revert"); setInterval(() => {}, 1000)',
      "did not answer within 1 seconds",
    ],
  ])("asks when the strategy %s", async ([, body, why], { m }) => {
    const red = m.broken();
    const r = await m.run(red, {
      MEND_STRATEGY: m.at.checkFile("strategy.mjs", body),
      MEND_STRATEGY_TIMEOUT_SECONDS: body.includes("setInterval") ? "1" : "60",
    });
    expect(r.result, r.err).toBe("ask");
    expect(r.reason).toContain(why);
    expect(m.head()).toBe(m.green);
  });
});
