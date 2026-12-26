/**
 * `ofs meets` (docs/cli.md): which open tasks would conflict, found by merging them, without
 * writing anything where they work (885, 886).
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ProgramResult } from "../../src/deliver/programs.js";
import { parted } from "../../src/runtime/meets-git.js";
import { countLaunches } from "../helpers/count-spawns.js";
import { gitIn } from "./helpers.js";
import {
  commit,
  lines,
  openTasks,
  places,
  remove,
  write,
} from "./meets-kit.js";

const logs = mkdtempSync(join(tmpdir(), "ofs-meets-test-"));
afterAll(() => rmSync(logs, { recursive: true, force: true }));

/** Every file under a folder with its bytes: work tree, index, refs, stash and objects. */
const bytesOf = (dir: string) =>
  new Map(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name))
      .map((path) => [path, readFileSync(path).toString("base64")]),
  );

/** The folders of earlier runs that are still in the temporary folder. */
const scratches = () =>
  readdirSync(tmpdir()).filter((name) => /^ofs-meets-\w{6}$/.test(name));

describe("ofs meets, the open tasks with each other", () => {
  it("names the two that change one line, with the file, and the third with none", async () => {
    const s = await openTasks(4);
    commit(s.tree(0), { "lines.txt": lines({ 3: "first" }) });
    commit(s.tree(1), { "lines.txt": lines({ 3: "second" }) });
    commit(s.tree(2), { "other.txt": "third\n" });
    const [a = "", b = ""] = s.ids;

    const [first, second, third, fourth] = places(await s.report());
    expect(first).toMatchObject({
      state: "merges",
      target: { branch: "main" },
      uncommitted: false,
      meets: [{ task: b, files: ["lines.txt"] }],
    });
    expect(second?.meets).toEqual([{ task: a, files: ["lines.txt"] }]);
    expect(third).toMatchObject({ state: "merges", meets: [] });
    expect(fourth).toMatchObject({ state: "nothing", meets: [] });

    const { out } = await s.ofs(["meets"]);
    const tip = gitIn(s.checkout, "rev-parse", "main").slice(0, 12);
    expect(out).toBe(
      s.ids
        .map((id, n) => {
          const other = [b, a][n];
          const row = `${id}  K-${n} change ${n}  waiting_gate\n`;
          if (n === 3) return `${row}  has changed nothing yet\n`;
          const met =
            other === undefined
              ? ""
              : `  conflicts with ${other} (K-${1 - n} change ${1 - n}) once one of them has landed: lines.txt\n`;
          return `${row}  merges with main (${tip})\n${met}`;
        })
        .join(""),
    );
  });

  it("says nothing of two that change different lines of one file", async () => {
    const s = await openTasks(2);
    commit(s.tree(0), { "lines.txt": lines({ 2: "first" }) });
    commit(s.tree(1), { "lines.txt": lines({ 10: "second" }) });
    for (const place of places(await s.report()))
      expect(place).toMatchObject({ state: "merges", meets: [] });
  });

  it("tells a conflict with the target from one with a task, and leaves out ended tasks", async () => {
    const s = await openTasks(4);
    const [a = "", b = "", c = "", ended = ""] = s.ids;
    const both = { "lines.txt": lines({ 3: "task" }) };
    commit(s.tree(0), { ...both, "new.txt": "first\n" });
    commit(s.tree(1), { ...both, "second.txt": "second\n" });
    commit(s.tree(2), { "new.txt": "third\n" });
    commit(s.tree(3), { "new.txt": "ended\n" });
    expect((await s.ofs(["cancel", ended])).code).toBe(0);
    commit(s.checkout, { "lines.txt": lines({ 3: "landed" }) });

    const report = await s.report();
    expect(report.tasks.map(({ id }) => id)).toEqual([a, b, c]);
    const [first, second, third] = places(report);
    expect(first).toMatchObject({
      state: "conflicts",
      conflicts: ["lines.txt"],
      // Not `lines.txt` again, which it has to mend whatever the other does.
      meets: [{ task: c, files: ["new.txt"] }],
      notCompared: [b],
    });
    expect(second).toMatchObject({ meets: [], notCompared: [a] });
    expect(third).toMatchObject({
      state: "merges",
      meets: [{ task: a, files: ["new.txt"] }],
      notCompared: [],
    });
    const { out } = await s.ofs(["meets"]);
    expect(out).toMatch(/conflicts with main \(\w{12}\) already: lines\.txt\n/);
    expect(out).toContain(
      `not compared with ${b} (K-1 change 1): neither merges with main now\n`,
    );
  });

  it("names the tasks it was not compared with in one order, whichever was read first", async () => {
    const s = await openTasks(6);
    for (const n of s.ids.keys())
      commit(s.tree(n), { "lines.txt": lines({ 3: `task ${n}` }) });
    commit(s.checkout, { "lines.txt": lines({ 3: "landed" }) });
    expect(places(await s.report()).map((p) => p?.notCompared)).toEqual(
      s.ids.map((id) => s.ids.filter((other) => other !== id).toSorted()),
    );
  });

  it("counts what a task got from a newer target as the target's, not as its work", async () => {
    const s = await openTasks(2);
    // The target sync fetches the branch and moves no ref: `main` stays where it was.
    gitIn(s.checkout, "checkout", "-q", "--detach");
    const newer = commit(s.checkout, { "lines.txt": lines({ 3: "landed" }) });
    gitIn(s.tree(0), "merge", "-q", newer);
    commit(s.tree(0), { "other.txt": "first\n" });
    commit(s.tree(1), { "lines.txt": lines({ 3: "second" }) });
    await s.synced(0, newer);
    const target = { branch: "main", commit: newer };
    expect(places(await s.report())).toMatchObject([
      { state: "merges", target, meets: [] },
      { state: "conflicts", target, conflicts: ["lines.txt"], meets: [] },
    ]);
  });

  it("compares a task with several repositories in each", async () => {
    const s = await openTasks(2, ["app", "lib"]);
    commit(s.tree(0, "app"), { "other.txt": "first\n" });
    commit(s.tree(0, "lib"), { "lines.txt": lines({ 3: "first" }) });
    commit(s.tree(1, "lib"), { "lines.txt": lines({ 3: "second" }) });
    const [a = "", b = ""] = s.ids;
    const { tasks } = await s.report();
    expect(tasks).toMatchObject([
      {
        repositories: [
          { repository: "acme-test/app", state: "merges", meets: [] },
          { state: "merges", meets: [{ task: b, files: ["lines.txt"] }] },
        ],
      },
      {
        repositories: [
          { repository: "acme-test/app", state: "nothing" },
          {
            repository: "acme-test/lib",
            meets: [{ task: a, files: ["lines.txt"] }],
          },
        ],
      },
    ]);
    const { out } = await s.ofs(["meets"]);
    expect(out).toContain("  acme-test/app: has changed nothing yet\n");
  });
});

describe("ofs meets, work that is not committed", () => {
  it("counts and marks it, and leaves every byte of the workspace and the repository", async () => {
    const s = await openTasks(3);
    const dir = s.tree(0);
    commit(dir, { "gone.txt": "gone\n" });
    // A stash, a staged change with another on top of it, a new file and a removed one.
    write(dir, { "other.txt": "stashed\n" });
    gitIn(dir, "stash", "push", "-q", "-m", "kept");
    write(dir, { "lines.txt": lines({ 3: "staged" }) });
    gitIn(dir, "add", "lines.txt");
    write(dir, {
      "lines.txt": lines({ 3: "not staged" }),
      "folder/new.txt": "first\n",
    });
    remove(join(dir, "gone.txt"));
    write(s.tree(1), { "lines.txt": lines({ 3: "second" }) });
    commit(s.tree(2), { "folder/new.txt": "third\n" });
    const [a = "", b = "", c = ""] = s.ids;

    const before = [bytesOf(dir), bytesOf(join(s.checkout, ".git"))];
    const left = scratches();
    const [first, second, third] = places(await s.report());
    expect([bytesOf(dir), bytesOf(join(s.checkout, ".git"))]).toEqual(before);
    expect(scratches()).toEqual(left);

    const meets = [
      { task: b, files: ["lines.txt"] },
      { task: c, files: ["folder/new.txt"] },
    ].toSorted((x, y) => x.task.localeCompare(y.task));
    expect(first).toMatchObject({ uncommitted: true, meets });
    expect(second).toMatchObject({
      uncommitted: true,
      meets: [{ task: a, files: ["lines.txt"] }],
    });
    expect(third).toMatchObject({ uncommitted: false });
    const { out } = await s.ofs(["meets"]);
    expect(out.match(/; uncommitted work counted\n/g)).toHaveLength(2);
  });
});

describe("ofs meets <commit>", () => {
  it("says which conflict once it has landed, and which with the target already", async () => {
    const s = await openTasks(4);
    commit(s.tree(0), { "lines.txt": lines({ 3: "first" }) });
    write(s.tree(1), { "other.txt": "second\n" });
    commit(s.tree(2), { "third.txt": "third\n" });
    commit(s.tree(3), { "other.txt": "fourth\n", "lines.txt": lines() });
    commit(s.checkout, { "other.txt": "landed\n" });
    gitIn(s.checkout, "checkout", "-q", "-b", "by-hand");
    const tip = commit(s.checkout, {
      "lines.txt": lines({ 3: "by hand" }),
      "third.txt": "by hand\n",
    });
    gitIn(s.checkout, "checkout", "-q", "main");

    for (const named of ["by-hand", tip]) {
      const report = await s.report(named);
      expect(report).toMatchObject({
        asked: named,
        landing: [{ commit: tip, conflicts: [] }],
      });
      expect(
        places(report).map((p) => [p?.state, p?.conflicts, p?.onceLanded]),
      ).toEqual([
        ["merges", [], ["lines.txt"]],
        ["conflicts", ["other.txt"], []],
        ["merges", [], ["third.txt"]],
        ["conflicts", ["other.txt"], []],
      ]);
    }
    const { out } = await s.ofs(["meets", "by-hand"]);
    expect(out).toContain(
      `by-hand (${tip.slice(0, 12)}) in acme-test/app merges with main (`,
    );
    expect(out).toContain("  conflicts once by-hand has landed: lines.txt\n");
  });

  it("reads HEAD where the command runs, and says when the commit itself conflicts", async () => {
    const s = await openTasks(2);
    commit(s.tree(0), { "lines.txt": lines({ 3: "first" }) });
    commit(s.tree(1), { "other.txt": "second\n" });
    const main = commit(s.checkout, { "other.txt": "landed\n" });
    const own = gitIn(s.tree(1), "rev-parse", "HEAD");
    expect((await s.report("HEAD")).landing).toMatchObject([{ commit: main }]);
    // From a folder outside the repository it is the main checkout's.
    const outside = await s.report("HEAD", s.tree(0, ".."));
    expect(outside.landing).toMatchObject([{ commit: main }]);
    expect((await s.report("HEAD", s.tree(1))).landing).toMatchObject([
      { commit: own, conflicts: ["other.txt"] },
    ]);
    const { out } = await s.ofs(["meets", own]);
    expect(out).toContain(
      "itself, so it was not compared with the tasks: other.txt\n",
    );
  });

  it("does not check a name when no open task can be read", async () => {
    const s = await openTasks(1);
    remove(s.tree(0));
    expect((await s.report("no-such-branch")).landing).toEqual([]);
  });

  it("refuses a name that is no commit", async () => {
    const s = await openTasks(1);
    const ran = await s.ofs(["meets", "no-such-branch"]);
    expect(ran.code).toBe(2);
    expect(ran.err).toContain(
      '"no-such-branch" names no commit of acme-test/app',
    );
  });
});

describe("ofs meets, a workspace that cannot be read", () => {
  it("has a line that says so, and the others are answered", async () => {
    const s = await openTasks(6);
    for (const n of [0, 1])
      commit(s.tree(n), { "lines.txt": lines({ 3: `task ${n}` }) });
    remove(s.tree(2));
    remove(join(s.tree(3), ".git"));
    const gitDir = gitIn(s.tree(4), "rev-parse", "--absolute-git-dir");
    write(gitDir, { "index.lock": "" });
    commit(s.tree(5), { "lines.txt": lines({ 3: "task 5" }) });
    expect(() =>
      gitIn(s.tree(5), "merge", "-q", `ofs/K-0-${s.ids[0]}`),
    ).toThrow();
    const [a = "", b = ""] = s.ids;

    const found = places(await s.report());
    expect(found.slice(0, 2).map((place) => place?.meets)).toEqual([
      [{ task: b, files: ["lines.txt"] }],
      [{ task: a, files: ["lines.txt"] }],
    ]);
    expect(found.slice(2).map((p) => [p?.state, p?.reason])).toEqual([
      ["unavailable", "its workspace is gone"],
      ["unavailable", "its workspace is broken: it is no git worktree"],
      [
        "unavailable",
        "a git command is at work in it, or one that was killed left its index.lock",
      ],
      ["unavailable", "it is in the middle of a merge"],
    ]);
    const { out } = await s.ofs(["meets"]);
    expect(out).toContain("  not compared: its workspace is gone\n");
  });
});

describe("ofs meets, a checkout that declares a filter", () => {
  it("says so of each task, in words that are not of a target sync", async () => {
    const s = await openTasks(1);
    commit(s.tree(0), { "lines.txt": lines({ 3: "first" }) });
    gitIn(s.checkout, "config", "filter.own.clean", "cat");
    expect(places(await s.report())).toMatchObject([
      {
        state: "unavailable",
        reason:
          'the checkout\'s own git configuration (local) declares the filter "own", which the runtime does not run',
      },
    ]);
  });
});

describe("ofs meets, the commit a task shares with its target", () => {
  const sha = "a".repeat(40);
  const shared = { code: 0, stdout: `${sha}\n`, stderr: "" };
  const died = { code: 3221225794, stdout: "", stderr: "" };
  const unread = { code: 128, stdout: "", stderr: "fatal: not read\n" };
  /** A `git` that ends as each of `ends` in turn, the last one from then on. */
  const gitThat = (...ends: ProgramResult[]) => {
    let asked = 0;
    const git = () => {
      asked += 1;
      return Promise.resolve(ends[asked - 1] ?? ends.at(-1) ?? shared);
    };
    return { git, asked: () => asked };
  };

  it("asks a git that failed again, and does not say that they share no history", async () => {
    const { git, asked } = gitThat(died, unread, shared);
    expect(await parted(git, sha, sha)).toBe(sha);
    expect(asked()).toBe(3);
  });

  it("gives git's own words when it keeps failing", async () => {
    const { git, asked } = gitThat(unread);
    await expect(parted(git, sha, sha)).rejects.toThrow(
      "(exit code 128): fatal: not read",
    );
    expect(asked()).toBe(5);
  });

  it("asks once when git says that they share none", async () => {
    const s = await openTasks(1);
    const other = gitIn(s.checkout, "commit-tree", "HEAD^{tree}", "-m", "own");
    commit(s.tree(0), { "lines.txt": lines({ 3: "first" }) });
    gitIn(s.tree(0), "reset", "-q", "--hard", other);
    expect(places(await s.report())).toMatchObject([
      { state: "unavailable", reason: "it shares no history with main" },
    ]);
    const { git, asked } = gitThat({ code: 1, stdout: "", stderr: "" });
    expect(await parted(git, sha, sha)).toBeUndefined();
    expect(asked()).toBe(1);
  });
});

describe("ofs meets, what it costs", () => {
  it("starts a fixed number of git processes for each of ten tasks", async () => {
    const s = await openTasks(10);
    for (const n of s.ids.keys())
      write(s.tree(n), { "lines.txt": lines({ 3: `task ${n}` }) });
    const log = join(logs, "launches.tsv");
    countLaunches(log);
    const report = await s.report();
    expect(places(report).map((place) => place?.meets.length)).toEqual(
      s.ids.map(() => 9),
    );
    const git = readFileSync(log, "utf8")
      .split("\n")
      .filter((line) => line.split("\t")[2] === "src");
    // The launches are counted at all: reading a task's work takes more than one.
    expect(git.length).toBeGreaterThan(10);
    // Ten for each task and a few for them all, although 45 pairs were merged in both orders.
    expect(git.length).toBeLessThanOrEqual(10 * 11);
  });
});

it("ofs meets says when no open task has a workspace", async () => {
  const s = await openTasks(0);
  expect((await s.ofs(["meets"])).out).toBe(
    "no open task of meets-factory has a git workspace\n",
  );
});
