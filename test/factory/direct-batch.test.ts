// @module-tag protection
/**
 * What `factory/land/direct.mjs` does with `LAND_BATCH` when several changes wait for the slot: one
 * check on all of them, one push of a commit for each, and fewer of them when they fail together.
 * What stops a batch halfway is in `direct-batch-stops.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect } from "vitest";
import { batchFailed } from "../../factory/land/direct.mjs";
import { BESIDE } from "../helpers/beside.js";
import { refOf } from "../helpers/repo-again.js";
import { fakeGh } from "../helpers/fake-gh.js";
import {
  AB,
  ABC,
  type Batch,
  DIRECT,
  it,
  RECHECK,
  SHORT,
} from "./direct-batch-setup.js";
import { git } from "./direct-repos.js";

const pullUrl = (number: number) => `https://forge.test/o/r/pull/${number}`;

describe("several changes that wait for the slot", BESIDE, () => {
  it("land on one check and one push, a commit for each in the order they came", async ({
    t,
  }) => {
    const { checking, busy, look, waitInLine, inLine, line, abc } = t;
    const before = t.at.tip();
    abc();
    const { env, runs } = checking();
    // The other tests of a batch start from `inLine`: it leaves what the three landings leave, in
    // the order they came. This test lands from what the landings themselves left.
    inLine(ABC, env);
    const written = line();
    rmSync(join(dirname(t.at.slot), "waiting"), { recursive: true });
    await waitInLine(ABC, env);
    expect(line().map(({ task }) => task)).toEqual(ABC);
    expect(line()).toEqual(written);

    const a = await look("t-a", { ...env, LAND_TITLE: "Title of a" });

    expect(a.outputs?.result, a.err).toBe("merged");
    expect(t.at.subjects()).toEqual([
      "Add c.txt",
      "Add b.txt",
      "Title of a",
      "initial",
    ]);
    // What is on the base is what was checked, file for file, on the tip it was checked on.
    expect(runs()).toHaveLength(1);
    expect(runs()[0]?.commit).toBe(t.at.tip());
    const landed = git(t.at.origin, "rev-list", "main").split("\n");
    expect(landed[3]).toBe(before);
    // The others end at their next look, also while somebody else lands.
    const free = busy();
    const b = await look("t-b", env);
    const c = await look("t-c", env);
    free();
    expect(runs()).toHaveLength(1);
    expect([a, b, c].map((ran) => ran.outputs?.commit)).toEqual([
      landed[2],
      landed[1],
      t.at.tip(),
    ]);
    for (const { outputs, err } of [a, b, c]) {
      expect(outputs?.result, err).toBe("merged");
      expect(outputs?.checked).toBe(
        `LAND_CHECK; it ran on ${t.at.tip()}, the last of 3 changes that landed together (tasks t-a, t-b, t-c)`,
      );
      expect(outputs?.ran).toBe(
        `LAND_CHECK of 3 changes together on main at ${before.slice(0, 12)} passed`,
      );
    }
    expect(t.at.leftovers()).toEqual([]);
    expect(readdirSync(join(dirname(t.at.slot), "waiting"))).toEqual([]);
  });

  it("have the titles of their pull requests, which each task closes itself", async ({
    t,
  }) => {
    const { checking, look, waitInLine, abc } = t;
    abc();
    const { env } = checking();
    const pull = (name: string, number: number) => ({
      match: ["pr", "view", pullUrl(number)],
      stdout: JSON.stringify({
        number,
        title: `The change ${name}`,
        body: "",
        state: "OPEN",
        baseRefName: "main",
        mergeCommit: null,
      }),
    });
    const gh = fakeGh(t.dir, [
      pull("a", 1),
      pull("b", 2),
      { match: ["pr", "close"] },
    ]);
    const mine = (number: number) => ({
      ...env,
      ...gh.env,
      PULL_REQUEST: pullUrl(number),
    });
    await waitInLine(["t-b"], mine(2));
    expect(gh.calls()).toEqual([]);

    expect((await look("t-a", mine(1))).outputs?.result).toBe("merged");
    expect(t.at.subjects().slice(0, 2)).toEqual([
      "The change b (#2)",
      "The change a (#1)",
    ]);
    const closed = () => gh.calls().filter((call) => call.args[1] === "close");
    expect(closed().map((call) => call.args[2])).toEqual([pullUrl(1)]);
    expect((await look("t-b", mine(2))).outputs?.result).toBe("merged");
    expect(closed()[1]?.args[2]).toBe(pullUrl(2));
    expect(closed()[1]?.args[4]).toContain(`Landed on main as ${t.at.tip()}`);
    expect(closed()[1]?.args[4]).toContain("(tasks t-a, t-b)");
  });

  it("take no more than the limit, and one at a time without one", async ({
    t,
  }) => {
    const { checking, look, waitInLine, inLine, abc } = t;
    abc();
    const { env, runs } = checking();
    await waitInLine(ABC, { ...env, LAND_BATCH: "" });
    expect(existsSync(join(dirname(t.at.slot), "waiting"))).toBe(false);

    inLine(ABC, env);
    await look("t-a", { ...env, LAND_BATCH: "2" });
    expect(t.at.subjects()).toEqual(["Add b.txt", "Add a.txt", "initial"]);
    expect(runs()).toHaveLength(1);
    expect((await look("t-c", { ...env, LAND_BATCH: "0" })).err).toContain(
      "LAND_BATCH is 0",
    );
  });

  it("leave out one that conflicts, which is tried again after them", async ({
    t,
  }) => {
    const { checking, look, inLine, abc } = t;
    abc({ "a.txt": "not a\n" });
    const { env, runs } = checking();
    inLine(ABC, env);

    expect((await look("t-a", env)).outputs?.result).toBe("merged");
    expect(t.at.subjects()).toEqual(["Add c.txt", "Add a.txt", "initial"]);
    const b = await look("t-b", env);
    expect(b.outputs?.result, b.err).toBe("behind");
    expect((await look("t-c", env)).outputs?.commit).toBe(t.at.tip());
    expect(runs()).toHaveLength(1);
  });
});

describe("changes that fail the check together", BESIDE, () => {
  it("are halved until the one that fails alone, and the others land", async ({
    t,
  }) => {
    const { checking, look, inLine, abc } = t;
    abc({ bad: "x\n" });
    const { env, runs } = checking();
    const all = { ...env, ...RECHECK };
    inLine(ABC, all);

    const a = await look("t-a", all);
    expect(a.outputs?.result, a.err).toBe("merged");
    expect(a.outputs?.checked).toBe("LAND_CHECK");
    expect(a.outputs?.note).toContain("3 changes together failed");
    expect(t.at.subjects()).toEqual(["Add a.txt", "initial"]);

    // The two that are left are known to fail together, so b is checked alone at once.
    const b = await look("t-b", all);
    expect(b.outputs?.result, b.err).toBe("broken");
    expect(b.outputs?.reason).toContain("passes there without it");
    const c = await look("t-c", all);
    expect(c.outputs?.result, c.err).toBe("merged");
    expect(t.at.subjects()).toEqual(["Add c.txt", "Add a.txt", "initial"]);

    // Beside the two runs of the recheck of b: all three, a, b and c.
    const files = runs().map((run) =>
      run.files.filter((f) => f !== "README.md"),
    );
    expect(files).toEqual([
      ["a.txt", "bad", "c.txt"],
      ["a.txt"],
      ["a.txt", "bad"],
      ["a.txt", "bad"],
      ["a.txt"],
      ["a.txt", "c.txt"],
    ]);
    expect(t.at.leftovers()).toEqual([]);
  });

  it("go on with fewer at the next look when the stage's limit has no room", async ({
    t,
  }) => {
    const { checking, look, inLine, abc } = t;
    abc({ bad: "x\n" });
    const { env, runs } = checking();
    const tight = {
      ...env,
      LAND_CHECK_TIMEOUT_SECONDS: "1800",
      OFS_STAGE_TIMEOUT_SECONDS: "2000",
    };
    inLine(ABC, tight);
    const first = await look("t-a", tight);
    expect(first.code, first.err).toBe(75);
    expect(first.outputs).toEqual({ waiting: batchFailed(3) });
    const second = await look("t-a", tight);
    expect(second.outputs?.result, second.err).toBe("merged");
    expect(runs()).toHaveLength(2);
    expect(t.at.subjects()).toEqual(["Add a.txt", "initial"]);
  });

  it("wait together, each without a check of its own, when the base is broken", async ({
    t,
  }) => {
    const { checking, look, inLine, ab } = t;
    t.at.putOnBase(t.at.task("breaker", { bad: "x\n" }));
    ab();
    const { env, runs } = checking();
    const all = { ...env, ...RECHECK };
    inLine(AB, all);
    const a = await look("t-a", all);
    expect(a.outputs?.waiting, a.err).toContain("fails the check too");
    const before = runs().length;
    const b = await look("t-b", all);
    expect(b.outputs?.waiting, b.err).toContain("fails the check too");
    expect(runs()).toHaveLength(before);
    expect(t.at.subjects()).toEqual(["Add bad", "initial"]);
  });
});

/** Code that puts somebody else's commit on the base. */
const other = (t: Batch) => {
  const tree = t.at.task("other", { "other.txt": "o\n" });
  return `git(${JSON.stringify(tree)}, "push", "-q", "origin", "HEAD:main");`;
};

describe("a base that moves under a batch", BESIDE, () => {
  it("gets the short check, with every change of the batch as the change's side", async ({
    t,
  }) => {
    const { checking, look, inLine, abc } = t;
    abc();
    const { env, runs } = checking(other(t));
    inLine(ABC, env);
    const a = await look("t-a", { ...env, ...SHORT });
    expect(a.outputs?.result, a.err).toBe("merged");
    expect(runs().map((run) => run.kind)).toEqual(["full", "short"]);
    expect(runs()[1]).toMatchObject({
      commit: t.at.tip(),
      heads: ABC.map((name) => refOf(join(t.dir, name))).join(" "),
      moved: { base: ["other.txt"], change: ["a.txt", "b.txt", "c.txt"] },
    });
    expect(t.at.subjects()).toHaveLength(5);
    expect((await look("t-b", env)).outputs?.moved).toBe("1");
  });

  it("gets the full check when a listed file is another task's of the batch", async ({
    t,
  }) => {
    const { checking, look, inLine, ab } = t;
    ab({ "locks/b": "b\n" });
    const { env, runs } = checking(other(t));
    inLine(AB, env);
    const listed = { LAND_MOVED_FULL_FILES: "locks/" };
    const a = await look("t-a", { ...env, ...SHORT, ...listed });
    expect(a.outputs?.result, a.err).toBe("merged");
    expect(runs().map((run) => run.kind)).toEqual(["full", "full"]);
  });

  it("gets the full check when a change went away as well", async ({ t }) => {
    const { checking, look, inLine, abc } = t;
    abc();
    const gone = `fs.rmSync(${JSON.stringify(join(t.dir, "t-b"))}, { recursive: true });`;
    const { env, runs } = checking(other(t) + gone);
    inLine(ABC, env);
    const a = await look("t-a", { ...env, ...SHORT });
    expect(a.outputs?.result, a.err).toBe("merged");
    expect(runs().map((run) => run.kind)).toEqual(["full", "full"]);
    expect(runs()[1]?.commit).toBe(t.at.tip());
    expect(git(t.at.origin, "ls-tree", "main", "b.txt")).toBe("");
  });
});

describe("what a landing says at its end", BESIDE, () => {
  it("names a flaky test of the first check also when the base moved after it", async ({
    t,
  }) => {
    const { checking, look } = t;
    t.at.task("t-a", { "a.txt": "a\n" });
    const tree = t.at.task("other", { "other.txt": "o\n" });
    const { env } = checking(
      `git(${JSON.stringify(tree)}, "push", "-q", "origin", "HEAD:main"); process.exit(1);`,
    );
    const recheck = t.at.checkFile(
      "recheck.cjs",
      'console.log("flaky: test/greeting.test.ts");',
    );
    const a = await look("t-a", { ...env, LAND_RECHECK: `node "${recheck}"` });
    expect(a.outputs?.result, a.err).toBe("merged");
    expect(a.outputs?.moved).toBe("1");
    expect(a.outputs?.note).toContain("flaky: test/greeting.test.ts");
  });

  it("says in the comment what vouched for a change that needed no check", ({
    t,
  }) => {
    const a = t.at.task("t-a", { "a.txt": "a\n" });
    const url = "https://forge.test/o/r/pull/1";
    const pull = { number: 1, title: "A", body: "", state: "OPEN" };
    const gh = fakeGh(t.dir, [
      { match: ["pr", "view"], stdout: JSON.stringify(pull) },
      { match: ["pr", "close"] },
    ]);
    const script = t.at.checkFile(
      "vouches.mjs",
      `import { main } from ${JSON.stringify(DIRECT.href)};
      await main(process.env, () => "no check ran: the tree is that of an earlier commit");`,
    );
    const ran = spawnSync(process.execPath, [script], {
      cwd: a,
      encoding: "utf8",
      env: {
        ...process.env,
        ...gh.env,
        ...t.checking().env,
        PULL_REQUEST: url,
        OFS_OUTPUTS_FILE: join(t.dir, "vouched.json"),
        OFS_STAGE_TIMEOUT_SECONDS: "",
      },
    });
    expect(ran.status, ran.stderr).toBe(0);
    const comment = gh.calls().at(-1)?.args[4];
    expect(comment).toContain(
      "What vouches for it: the tree is that of an earlier commit. Checks this landing ran: none.",
    );
    expect(comment).not.toContain("on the strength of");
  });
});
