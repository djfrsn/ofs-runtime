// @module-tag protection
/**
 * What `factory/land/direct.mjs` does when the base moves while it checks a change: it keeps its
 * slot and goes round again on the new tip, with `LAND_MOVED_CHECK` for what is new where that may
 * stand in for the full check, and never pushes on a tip that neither of them passed on.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect } from "vitest";
import { z } from "zod";
import { BESIDE } from "../helpers/beside.js";
import { commitAgain, refOf } from "../helpers/repo-again.js";
import { fakeGh } from "../helpers/fake-gh.js";
import { CHECK, git, it, type Landing } from "./direct-repos.js";
import { PR_URL } from "./queue-forge.js";

/** One run of a check, as it wrote it down. */
const Seen = z.object({
  /** `full1`, `short1`, ...: which check, and its how-many-eth run. */
  run: z.string(),
  /** The commit that is checked. */
  commit: z.string(),
  /** The process that holds the slot. */
  holder: z.number(),
  /** Whether what the full check installed, and what it left lying about, is there. */
  installed: z.boolean(),
  stray: z.boolean(),
  /** What the landing told the check. */
  told: z.record(z.string(), z.string()),
  files: z
    .object({ base: z.array(z.string()), change: z.array(z.string()) })
    .nullable(),
});

/**
 * The settings of a landing with both checks. During the run that `pushes` names, somebody else's
 * commit reaches the base; the runs in `fails` fail. `runs` are the notes of the runs so far.
 */
function checks(
  at: Landing,
  other: string,
  pushes: Record<string, string>,
  fails: string[] = [],
) {
  const notes = join(at.dir, "runs");
  writeFileSync(notes, "");
  const script = (kind: string) =>
    at.checkFile(
      `${kind}.cjs`,
      `
      const fs = require("node:fs");
      const git = (cwd, ...args) => require("node:child_process").execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
      const before = fs.readFileSync(${JSON.stringify(notes)}, "utf8").split("\\n").filter((line) => line.includes('"run":"${kind}'));
      const run = "${kind}" + (before.length + 1);
      const told = Object.fromEntries(Object.entries(process.env).filter(([n]) => /^(LAND_|PULL_REQUEST$|OFS_OUTPUTS_FILE$)/.test(n)));
      fs.appendFileSync(${JSON.stringify(notes)}, JSON.stringify({
        run, commit: fs.readFileSync(fs.readFileSync(".git", "utf8").replace("gitdir: ", "").trim() + "/HEAD", "utf8").trim(),
        holder: JSON.parse(fs.readFileSync(${JSON.stringify(at.slot)}, "utf8")).pid,
        installed: fs.existsSync("installed"), stray: fs.existsSync("stray.txt"), told,
        files: told.LAND_MOVED_FILES ? JSON.parse(fs.readFileSync(told.LAND_MOVED_FILES, "utf8")) : null,
      }) + "\\n");
      if ("${kind}" === "full") { fs.mkdirSync("installed"); fs.writeFileSync("installed/x", ""); fs.writeFileSync("stray.txt", ""); }
      const commit = ${JSON.stringify(pushes)}[run];
      if (commit) git(${JSON.stringify(other)}, "push", "-q", "origin", commit + ":main");
      console.log(run + " says so");
      if (${JSON.stringify(fails)}.includes(run)) process.exit(1);
      `,
    );
  const runs = () =>
    readFileSync(notes, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => Seen.parse(JSON.parse(line)));
  return {
    env: {
      LAND_CHECK: CHECK,
      CHECK_FILE: script("full"),
      LAND_MOVED_CHECK: 'node -e "require(process.env.SHORT_FILE)"',
      SHORT_FILE: script("short"),
    },
    runs,
    /** Each run with the tip of the base under the commit it checked. */
    ranOn: () => {
      const seen = runs();
      const parents = seen.map((run) => `${run.commit}^`);
      const tips = git(at.work, "rev-parse", ...parents).split("\n");
      return seen.map((run, nth) => [run.run, tips[nth]]);
    },
  };
}

/** Somebody else's worktree with a commit for each of `files`, each on the one before. */
function theirs(at: Landing, ...files: Record<string, string>[]) {
  const [first = {}, ...more] = files;
  const tree = at.task("other", first);
  const commits = [refOf(tree)];
  for (const next of more)
    commits.push(
      commitAgain(tree, next, `Add ${Object.keys(next).join(", ")}`),
    );
  const nth = (n: number) => commits[n] ?? "";
  return { tree, first: nth(0), second: nth(1) };
}

const mine = (at: Landing) =>
  at.task("task-a", { "a.txt": "a\n", ".gitignore": "installed/\n" });
const short = (sha: string) => sha.slice(0, 12);

describe(
  "a base that moves while a landing checks, with LAND_MOVED_CHECK",
  BESIDE,
  () => {
    it("runs only the short check on the new combination, in one run that keeps its slot, and says so on the pull request", async ({
      at,
    }) => {
      const before = at.tip();
      const other = theirs(at, { "other.txt": "o\n" });
      const a = mine(at);
      const { env, runs, ranOn } = checks(at, other.tree, {
        full1: other.first,
      });
      const pull = {
        number: 7,
        title: "Add a",
        body: "",
        state: "OPEN",
        baseRefName: "main",
        mergeCommit: null,
      };
      const gh = fakeGh(at.dir, [
        { match: ["pr", "view", PR_URL], stdout: JSON.stringify(pull) },
        { match: ["pr", "close", PR_URL] },
      ]);

      const ran = await at.run(a, { ...gh.env, ...env, PULL_REQUEST: PR_URL });

      expect(ran.outputs?.result, ran.err).toBe("merged");
      expect(ran.outputs?.commit).toBe(at.tip());
      expect(at.subjects()).toEqual(["Add a (#7)", "Add other.txt", "initial"]);
      const [full, moved] = runs();
      expect(ranOn()).toEqual([
        ["full1", before],
        ["short1", other.first],
      ]);
      expect(moved?.holder).toBe(full?.holder);
      // What the full check installed is kept, and nothing else that it left.
      expect([moved?.installed, moved?.stray]).toEqual([true, false]);
      expect(full?.told).toEqual({});
      expect(moved?.told).toEqual({
        LAND_MOVED_FROM: before,
        LAND_MOVED_TO: other.first,
        LAND_MOVED_CHANGE: refOf(a),
        LAND_MOVED_FILES: expect.any(String),
      });
      expect(moved?.files).toEqual({
        base: ["other.txt"],
        change: [".gitignore", "a.txt"],
      });
      expect(ran.outputs?.ran).toBe(
        `LAND_CHECK on main at ${short(before)} passed; LAND_MOVED_CHECK on main at ${short(other.first)} passed`,
      );
      expect(ran.outputs?.moved).toBe("1");
      expect(ran.outputs?.checked).toBe(
        `LAND_CHECK on main at ${short(before)}, and LAND_MOVED_CHECK on main at ${short(other.first)} for what it took in since`,
      );
      expect(at.leftovers()).toEqual([]);

      // Read once more for the second round and before the close: a person may have merged or closed
      // it meanwhile.
      expect(gh.calls().map((call) => call.args[1])).toEqual([
        "view",
        "view",
        "view",
        "close",
      ]);
      // The comment says which check ran on which tip, and how often the base moved.
      const comment = gh.calls().at(-1)?.args[4] ?? "";
      expect(comment).toContain(`Landed on main as ${at.tip()}`);
      expect(comment).toContain(
        `Checks this landing ran: LAND_CHECK on main at ${short(before)} passed; LAND_MOVED_CHECK on main at ${short(other.first)} passed. main moved once during the landing.`,
      );
    });

    it("lands a change that only the short check fails, on the full check", async ({
      at,
    }) => {
      const other = theirs(at, { "other.txt": "o\n" });
      const { env, runs, ranOn } = checks(
        at,
        other.tree,
        { full1: other.first },
        ["short1"],
      );

      const ran = await at.run(mine(at), env);

      expect(ran.outputs?.result, ran.err).toBe("merged");
      expect(git(at.origin, "rev-parse", "main^")).toBe(other.first);
      expect(runs().map((run) => run.run)).toEqual([
        "full1",
        "short1",
        "full2",
      ]);
      expect(ranOn().at(-1)).toEqual(["full2", other.first]);
      // The full check starts from a new worktree, as ever.
      expect(runs().at(-1)?.installed).toBe(false);
      expect(ran.outputs?.checked).toBe("LAND_CHECK");
      expect(ran.outputs?.note).toContain(
        "so the full one decided: short1 says",
      );
      expect(at.leftovers()).toEqual([]);
    });

    it("does not land a change that the full check fails after the short one", async ({
      at,
    }) => {
      const other = theirs(at, { "other.txt": "o\n" });
      const { env } = checks(at, other.tree, { full1: other.first }, [
        "short1",
        "full2",
      ]);

      const ran = await at.run(mine(at), env);

      expect(ran.outputs?.result, ran.err).toBe("failed");
      expect(ran.outputs?.reason).toContain("full2 says so");
      expect(ran.outputs?.ran).toMatch(
        new RegExp(
          `LAND_MOVED_CHECK on main at ${short(other.first)} failed \\(exit code 1\\); LAND_CHECK on main at ${short(other.first)} failed \\(exit code 1\\)$`,
        ),
      );
      expect(at.tip()).toBe(other.first);
      expect(at.leftovers()).toEqual([]);
    });
  },
);

describe(
  "a base that moves into a conflict, or once more, with LAND_MOVED_CHECK",
  BESIDE,
  () => {
    it("ends as behind when the two sides conflict, and pushes nothing", async ({
      at,
    }) => {
      const other = theirs(at, { "a.txt": "not a\n" });
      const { env, runs } = checks(at, other.tree, { full1: other.first });

      const ran = await at.run(mine(at), env);

      expect(ran.outputs?.result, ran.err).toBe("behind");
      expect(ran.outputs?.reason).toBe(
        `the task's branch conflicts with main at ${other.first}`,
      );
      expect(ran.outputs?.moved).toBe("1");
      expect(runs().map((run) => run.run)).toEqual(["full1"]);
      expect(at.tip()).toBe(other.first);
      expect(at.leftovers()).toEqual([]);
    });

    it("checks what is new since the full check again when the base moves during the short one", async ({
      at,
    }) => {
      const before = at.tip();
      const other = theirs(at, { "one.txt": "1\n" }, { "two.txt": "2\n" });
      const { env, runs, ranOn } = checks(at, other.tree, {
        full1: other.first,
        short1: other.second,
      });

      const ran = await at.run(mine(at), env);

      expect(ran.outputs?.result, ran.err).toBe("merged");
      const seen = runs();
      expect(ranOn()).toEqual([
        ["full1", before],
        ["short1", other.first],
        ["short2", other.second],
      ]);
      // From the tip the full check passed on, not from the one the short check did.
      expect(seen.at(-1)?.told["LAND_MOVED_FROM"]).toBe(before);
      expect(seen.at(-1)?.files?.base).toEqual(["one.txt", "two.txt"]);
      // What is on the base stands on the last tip that was checked, and only once.
      expect(git(at.origin, "rev-parse", "main^")).toBe(other.second);
      expect(at.subjects()).toHaveLength(4);
      expect(ran.outputs?.moved).toBe("2");
      expect(at.leftovers()).toEqual([]);
    });
  },
);

describe("when the full check runs again and not the short one", BESIDE, () => {
  it.for([
    ["the base's side", "locks/other.lock", "a.txt"],
    ["the change's side", "other.txt", "locks/mine.lock"],
  ] as const)("is a listed file on %s", async ([, their, my], { at }) => {
    const other = theirs(at, { [their]: "o\n" });
    const a = at.task("task-a", { [my]: "a\n" });
    const { env, runs, ranOn } = checks(at, other.tree, { full1: other.first });

    const ran = await at.run(a, {
      ...env,
      LAND_MOVED_FULL_FILES: "*package.json locks/",
    });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ranOn()).toContainEqual(["full2", other.first]);
    expect(runs()).toHaveLength(2);
    expect(ran.outputs?.note).toMatch(
      /the full check ran again: locks\/\w+\.lock changed/,
    );
  });

  it("is a base that moved more often than the set number since the full check passed", async ({
    at,
  }) => {
    const other = theirs(at, { "one.txt": "1\n" }, { "two.txt": "2\n" });
    const { env, runs, ranOn } = checks(at, other.tree, {
      full1: other.first,
      short1: other.second,
    });

    const ran = await at.run(mine(at), { ...env, LAND_MOVED_MAX_TIMES: "1" });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(runs().map((run) => run.run)).toEqual(["full1", "short1", "full2"]);
    expect(ranOn().at(-1)).toEqual(["full2", other.second]);
    expect(ran.outputs?.note).toContain("main moved 2 times since it passed");
  });

  it("is a base that moved by more commits than the set number", async ({
    at,
  }) => {
    const other = theirs(at, { "one.txt": "1\n" }, { "two.txt": "2\n" });
    const { env, runs } = checks(at, other.tree, { full1: other.second });

    const ran = await at.run(mine(at), { ...env, LAND_MOVED_MAX_COMMITS: "1" });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(runs().map((run) => run.run)).toEqual(["full1", "full2"]);
    expect(ran.outputs?.note).toContain("main took in 2 commits");
  });

  it("is a tree that was vouched for before the base moved, which no check passed on", async ({
    at,
  }) => {
    const other = theirs(at, { "other.txt": "o\n" });
    const a = mine(at);
    const { env, ranOn } = checks(at, other.tree, {});
    // Vouches for the first tree only, and the base moves before that is pushed.
    const script = at.checkFile(
      "vouches.mjs",
      `import { execFileSync } from "node:child_process";
      import { main } from ${JSON.stringify(new URL("../../factory/land/direct.mjs", import.meta.url).href)};
      let asked = 0;
      await main(process.env, () => {
        asked += 1;
        if (asked > 1) return undefined;
        execFileSync("git", ["push", "-q", "origin", "HEAD:main"], { cwd: ${JSON.stringify(other.tree)}, stdio: "pipe" });
        return "no check ran: the tree is known";
      });`,
    );
    const file = join(at.dir, "vouched.json");
    const ran = spawnSync(process.execPath, [script], {
      cwd: a,
      encoding: "utf8",
      env: {
        ...process.env,
        ...env,
        OFS_OUTPUTS_FILE: file,
        OFS_STAGE_TIMEOUT_SECONDS: "",
      },
    });

    expect(ran.status, ran.stderr).toBe(0);
    expect(JSON.parse(readFileSync(file, "utf8"))).toMatchObject({
      result: "merged",
      checked: "LAND_CHECK",
      moved: "1",
    });
    expect(ranOn()).toEqual([["full1", other.first]]);
  });
});

describe(
  "a base that moves, and the settings and limits of the landing",
  BESIDE,
  () => {
    it("runs the full check again in the same run when no short check is set", async ({
      at,
    }) => {
      const other = theirs(at, { "other.txt": "o\n" });
      const { env, runs } = checks(at, other.tree, { full1: other.first });

      const ran = await at.run(mine(at), { ...env, LAND_MOVED_CHECK: "" });

      expect(ran.outputs?.result, ran.err).toBe("merged");
      expect(runs().map((run) => run.run)).toEqual(["full1", "full2"]);
      expect(runs()[0]?.holder).toBe(runs()[1]?.holder);
      expect(ran.outputs?.checked).toBe("LAND_CHECK");
      expect(git(at.origin, "rev-parse", "main^")).toBe(other.first);
      expect(at.leftovers()).toEqual([]);
    });

    it("gives the slot back when the stage's limit has no room for the next check", async ({
      at,
    }) => {
      const other = theirs(at, { "other.txt": "o\n" });
      const a = mine(at);
      const line =
        "landing: main moved while the change was checked, landing again";
      // The short check fits after the first full one, and a second full one does not.
      const { env, runs } = checks(at, other.tree, { full1: other.first }, [
        "short1",
      ]);
      const bounds = {
        ...env,
        LAND_CHECK_TIMEOUT_SECONDS: "3000",
        LAND_MOVED_CHECK_TIMEOUT_SECONDS: "600",
        OFS_STAGE_TIMEOUT_SECONDS: "3200",
      };

      const ran = await at.run(a, bounds);

      expect(ran.code, ran.err).toBe(75);
      expect(ran.outputs).toEqual({ waiting: line });
      expect(runs().map((run) => run.run)).toEqual(["full1", "short1"]);
      expect(at.tip()).toBe(other.first);
      expect(at.leftovers()).toEqual([]);

      // The next run has no pass of the full check to build on.
      const next = await at.run(a, bounds);
      expect(next.outputs?.result, next.err).toBe("merged");
      expect(runs().at(-1)?.run).toBe("full2");
    });

    it("refuses a number or a path that is not one, before it checks", async ({
      at,
    }) => {
      const a = mine(at);
      const { env, runs } = checks(at, a, {});
      const number = await at.run(a, { ...env, LAND_MOVED_MAX_TIMES: "often" });
      expect(number.code).toBe(1);
      expect(number.err).toContain("LAND_MOVED_MAX_TIMES is often");
      const path = await at.run(a, { ...env, LAND_MOVED_FULL_FILES: ":(no)x" });
      expect(path.code).toBe(1);
      expect(path.err).toContain("LAND_MOVED_FULL_FILES");
      expect(runs()).toEqual([]);
      expect(existsSync(at.slot)).toBe(false);
    });
  },
);
