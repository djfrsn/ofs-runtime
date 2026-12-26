// @module-tag protection
/**
 * A test file names its group (docs/quality.md): the checkpoint refuses a new one that does not,
 * a script reads the group of any (factory/land/groups.mjs), and one command runs a group.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { groupOf } from "../../factory/land/groups.mjs";
import { git } from "../helpers/delivery.js";
import { copyRepo } from "../helpers/repo-template.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();

/** The text of a test file with this tag. Put together here: Vitest reads the line anywhere in a file. */
const tagged = (group: string) => `// @module${"-tag"} ${group}\nold\n`;

const scripts = {
  "check:delivery": "echo types checked",
  test: "echo tests",
};
/** Stands in for Vitest: prints the files it was given, and fails when one is named `red`. */
const VITEST = `const files = process.argv.slice(3);
console.log("ran", ...files);
process.exit(files.some((file) => file.includes("red")) ? 1 : 0);`;

/** A repository with a test from before the groups, and a branch of it. */
function workspace() {
  const repo = copyRepo(temp("groups"), {
    "package.json": JSON.stringify({ scripts }),
    "app/package.json": JSON.stringify({ scripts }),
    "test/old.test.ts": "one\ntwo\nthree\nfour\n",
    "test/store.test.ts": tagged("data"),
    "test/red.test.ts": tagged("protection"),
    "test/browser/page.test.ts": tagged("protection"),
    "app/src/page.test.tsx": tagged("protection"),
  });
  const base = git(repo, "rev-parse", "HEAD");
  const add = (file: string, text: string) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), text);
  };
  const run = (script: string, args: string[], env: NodeJS.ProcessEnv = {}) => {
    const path = new URL(`../../quality/${script}`, import.meta.url);
    const { OFS_TASK_BASE: _, ...clean } = process.env;
    const done = spawnSync(process.execPath, [fileURLToPath(path), ...args], {
      cwd: repo,
      env: { ...clean, ...env },
      encoding: "utf8",
    });
    return { status: done.status, out: done.stdout, err: done.stderr };
  };
  const checkpoint = (env: NodeJS.ProcessEnv = { OFS_TASK_BASE: base }) =>
    run("checkpoint.ts", [], env);
  return { repo, base, add, run, checkpoint };
}

describe("the checkpoint and a new test file", () => {
  it("is refused without a group, committed or not, in one sentence that names the three (AC1)", () => {
    const { repo, add, checkpoint } = workspace();
    add("app/src/new.test.tsx", "new\n");
    git(repo, "add", ".");
    git(repo, "commit", "-m", "a test");
    add("test/new.test.ts", "new\n");
    add("test/other.test.ts", tagged("important"));
    const { status, out, err } = checkpoint();
    expect(status).toBe(1);
    expect(err.trim().split("\n")).toHaveLength(1);
    for (const said of [
      "app/src/new.test.tsx, test/new.test.ts, test/other.test.ts",
      "`data` (",
      "`protection` (",
      "`ordinary` (",
    ])
      expect(err).toContain(said);
    // Before anything that takes longer.
    expect(out).not.toContain("types checked");
  });

  it("is refused where nobody names a base, by where the branch left main (AC1)", () => {
    const { repo, base, add, checkpoint } = workspace();
    add("test/new.test.ts", "new\n");
    // Without one it cannot say which tests the change needs, so it does not pass.
    expect(checkpoint({})).toMatchObject({
      status: 1,
      err: expect.stringContaining("No base to compare with"),
    });
    git(repo, "update-ref", "refs/remotes/origin/main", base);
    expect(checkpoint({})).toMatchObject({
      status: 1,
      err: expect.stringContaining("names its group"),
    });
  });

  it("is not one that a merge of a newer main brought, whatever base is named", () => {
    const { repo, add, checkpoint } = workspace();
    git(repo, "checkout", "-q", "-b", "newer");
    add("test/of-main.test.ts", "new\n");
    git(repo, "add", ".");
    git(repo, "commit", "-m", "on main");
    git(repo, "update-ref", "refs/remotes/origin/main", "HEAD");
    git(repo, "checkout", "-q", "-");
    git(repo, "merge", "-q", "--no-ff", "-m", "take in main", "newer");
    expect(checkpoint().err).not.toContain("names its group");
    add("test/own.test.ts", "new\n");
    const { status, err } = checkpoint();
    expect(status).toBe(1);
    expect(err).toContain("test/own.test.ts: a new test file");
    expect(err).not.toContain("of-main");
  });

  it("passes with a group, and so does an older file that is changed, moved or removed without one (AC2)", () => {
    const { repo, add, checkpoint } = workspace();
    for (const group of ["data", "protection", "ordinary"])
      add(`test/${group}.test.ts`, tagged(group));
    add("test/helper.ts", "no test\n");
    add("test/old.test.ts", "one\ntwo\nthree\nfour\nfive\n");
    // Not an empty stderr: on Windows Node warns there of the shell that npm is started through.
    const passed = checkpoint();
    expect(passed).toMatchObject({
      status: 0,
      out: expect.stringContaining("types checked"),
    });
    expect(passed.err).not.toContain("names its group");
    git(repo, "mv", "test/old.test.ts", "test/moved.test.ts");
    git(repo, "rm", "-q", "test/store.test.ts");
    const { status, out } = checkpoint();
    expect(status).toBe(0);
    expect(out).toContain("types checked");
  });
});

describe("the group of a test file", () => {
  it("is the one it names, and ordinary for a file that names none (AC3)", () => {
    const { repo, add } = workspace();
    add("test/plain.test.ts", tagged("ordinary"));
    add("test/both.test.ts", tagged("protection") + tagged("data"));
    const groups = [
      "test/store.test.ts",
      "app/src/page.test.tsx",
      "test/plain.test.ts",
      "test/old.test.ts",
      "test/both.test.ts",
    ].map((file) => groupOf(file, repo));
    expect(groups).toEqual([
      "data",
      "protection",
      "ordinary",
      "ordinary",
      "data",
    ]);
    expect(groupOf(join(repo, "test/store.test.ts"))).toBe("data");
  });

  it("is an error for a file that is not there, which must not pass for an ordinary one", () => {
    const { repo } = workspace();
    expect(() => groupOf("test/gone.test.ts", repo)).toThrow(/ENOENT/);
  });
});

describe("npm run test:group", () => {
  it("runs the files of the group in both packages, and fails when either does", () => {
    const { add, run } = workspace();
    for (const folder of ["", "app/"])
      add(`${folder}node_modules/vitest/vitest.mjs`, VITEST);
    const ran = (group: string) => {
      const { status, out } = run("test-group.ts", [group]);
      return { status, out: out.trim().split("\n") };
    };
    expect(ran("data")).toEqual({ status: 0, out: ["ran test/store.test.ts"] });
    expect(ran("ordinary")).toEqual({
      status: 0,
      out: ["ran test/old.test.ts"],
    });
    expect(ran("protection")).toEqual({
      status: 1,
      out: ["ran test/red.test.ts", "ran src/page.test.tsx"],
    });
    expect(run("test-group.ts", ["others"])).toMatchObject({
      status: 2,
      err: expect.stringContaining("data | protection | ordinary"),
    });
  });
});
