/**
 * The near match of a failed task (docs/cli.md, "A near match"; D-near-match-1 and 2): what the
 * runner records of a commit that holds most of the task's change, and what it leaves. It resolves
 * nothing by it. The answers are in `near-match-answer.test.ts`.
 */
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { commitChanges } from "../../src/runtime/near-match-git.js";
import {
  commit,
  expectUnresolved,
  failedTask,
  mergedNote,
  resolutions,
  squash,
  withRunner,
} from "./found-work-kit.js";
import { gitIn } from "./helpers.js";
import {
  corrected,
  FILE,
  firstLines,
  nearMatches,
  text,
} from "./near-match-kit.js";

describe("a commit that holds most of a failed task's change", () => {
  it("is recorded with its counts and the line that differs, once, and resolves nothing", async () => {
    const { s, at } = await corrected();
    const said = await s.start();
    expect(said).toContain(
      `${s.taskId} has a near match, which waits for an answer (ofs show ${s.taskId}): 41 of 42 changed lines are in acme-test/app at ${at.slice(0, 12)} "Add the lines (#9)"`,
    );
    const seconds = Number(gitIn(s.checkout, "log", "-1", "--format=%ct", at));
    const recorded = [
      {
        kind: "found",
        repo: "acme-test/app",
        branch: "main",
        commit: at,
        title: "Add the lines (#9)",
        committedAt: new Date(seconds * 1000).toISOString(),
        matching: 41,
        total: 42,
        files: [
          {
            path: FILE,
            taskLines: 1,
            onlyTask: ["+line 7"],
            targetLines: 1,
            onlyTarget: ["+line 7 corrected"],
          },
        ],
        filesTotal: 1,
      },
    ];
    expect(await nearMatches(s)).toEqual(recorded);
    await expectUnresolved(s);

    const shown = await s.ofs(["show", s.taskId]);
    expect(shown.out).toContain("near match: 41 of 42 changed lines are in");
    expect(shown.out).toContain("        +line 7\n");
    expect(shown.out).toContain("        +line 7 corrected\n");
    for (const flag of ["--confirm", "--refuse"])
      expect(shown.out).toContain(
        `ofs resolve ${s.taskId} ${flag} ${at.slice(0, 12)}`,
      );
    expect((await s.ofs(["tasks"])).out).toContain(
      `near match: 41 of 42 changed lines are in acme-test/app at ${at.slice(0, 12)}`,
    );
    expect((await s.ofs(["log", s.taskId])).out).toContain(
      "near match found: 41 of 42 changed lines are in",
    );

    // Another runner finds the same commit, and the target moved on: nothing is added.
    commit(s.checkout, { "later.txt": "later\n" });
    await s.start();
    expect(await nearMatches(s)).toEqual(recorded);
    expect((await s.ofs(["verify", s.taskId])).code).toBe(0);
  });

  it("is offered from 60% of the lines on, and not below", async () => {
    const s = await failedTask();
    commit(s.worktree, { [FILE]: text(50) });
    const base = gitIn(s.checkout, "rev-parse", "HEAD");
    const replace = (changed: number) => {
      gitIn(s.checkout, "reset", "-q", "--hard", base);
      return commit(s.checkout, { [FILE]: text(50, firstLines(changed)) });
    };
    // 40% of the lines, then one line short of 60%.
    for (const changed of [30, 21]) {
      replace(changed);
      await s.start();
      expect(await nearMatches(s)).toEqual([]);
    }
    const at = replace(20);
    await s.start();
    expect(await nearMatches(s)).toMatchObject([
      { commit: at, matching: 30, total: 50 },
    ]);
  });

  it("is not looked for when the task changed fewer than 10 lines", async () => {
    for (const lines of [6, 9]) {
      const s = await failedTask();
      commit(s.worktree, { [FILE]: text(lines) });
      // Every line of it, and one more in the same place, so that it does not merge.
      commit(s.checkout, { [FILE]: `${text(lines)}more\n` });
      await s.start();
      expect(await nearMatches(s)).toEqual([]);
      await expectUnresolved(s);
    }
  });

  it("counts removed lines, a line in another file not, and a file only one side has as a difference", async () => {
    const s = await failedTask({
      checkout: (dir) => void commit(dir, { "old.txt": text(12) }),
    });
    commit(s.worktree, {
      "old.txt": "",
      "a.txt": "moved\n",
      "two words.txt": "-- x\n",
      "task.bin": "\0",
    });
    const at = commit(s.checkout, {
      "old.txt": "",
      "b.txt": "moved\n",
      "two words.txt": "-- x\u001b[31m\n",
    });
    await s.start();
    const [found] = await nearMatches(s);
    expect(found).toMatchObject({ commit: at, matching: 12, total: 14 });
    const byPath = z
      .array(z.looseObject({ path: z.string() }))
      .parse(found?.["files"])
      .toSorted((a, b) => a.path.localeCompare(b.path));
    expect(byPath).toMatchObject([
      { path: "a.txt", only: "task", onlyTask: ["+moved"], onlyTarget: [] },
      { path: "b.txt", only: "target", onlyTask: [], onlyTarget: ["+moved"] },
      { path: "task.bin", only: "task", taskLines: 0, targetLines: 0 },
      {
        path: "two words.txt",
        onlyTask: ["+-- x"],
        onlyTarget: ["+-- x�[31m"],
      },
    ]);
    expect((await s.ofs(["show", s.taskId])).out).toContain(
      "    task.bin (changed only in the task's work)\n",
    );
  });

  it("is found in a merge commit, whose change is the one against its first parent", async () => {
    const s = await failedTask();
    commit(s.worktree, { [FILE]: text(42) });
    gitIn(s.checkout, "checkout", "-q", "-b", "fixed");
    commit(s.checkout, { [FILE]: text(42, [3]) });
    gitIn(s.checkout, "checkout", "-q", "main");
    commit(s.checkout, { "other.txt": "other\n" });
    gitIn(s.checkout, "merge", "-q", "--no-ff", "-m", "merged", "fixed");
    const at = gitIn(s.checkout, "rev-parse", "HEAD");
    await s.start();
    expect(await nearMatches(s)).toMatchObject([{ commit: at, matching: 41 }]);
  });
});

describe("the lines of a commit", () => {
  it("are read under a path git quotes, and from a line that looks like a header", async () => {
    // Given as git writes it: Windows has no file of that name.
    const id = "a".repeat(40);
    const name = String.raw`bell\a.txt`;
    const stdout = [
      id,
      `diff --git "a/${name}" "b/${name}"`,
      "index 1111111..2222222 100644",
      `--- "a/${name}"`,
      `+++ "b/${name}"`,
      "@@ -1 +1 @@",
      "--- a/other.txt",
      String.raw`\ No newline at end of file`,
      "+x",
      "",
    ].join("\n");
    const git = () => Promise.resolve({ code: 0, stdout, stderr: "" });
    const changes = await commitChanges(git, [{ id }]);
    expect([...(changes.get(id) ?? [])]).toEqual([
      [name, ["--- a/other.txt", "+x"]],
    ]);
  });

  it("are all there for a file that became a symlink, which git writes in two parts", async () => {
    const id = "a".repeat(40);
    const stdout = [
      id,
      "diff --git a/link b/link",
      "deleted file mode 100644",
      "index 1111111..0000000",
      "--- a/link",
      "+++ /dev/null",
      "@@ -1,2 +0,0 @@",
      "-one",
      "-two",
      "diff --git a/link b/link",
      "new file mode 120000",
      "index 0000000..2222222",
      "--- /dev/null",
      "+++ b/link",
      "@@ -0,0 +1 @@",
      "+target",
      String.raw`\ No newline at end of file`,
      "",
    ].join("\n");
    const git = () => Promise.resolve({ code: 0, stdout, stderr: "" });
    const changes = await commitChanges(git, [{ id }]);
    expect([...(changes.get(id) ?? [])]).toEqual([
      ["link", ["-one", "-two", "+target"]],
    ]);
  });
});

describe("a near match beside another commit", () => {
  it("is not recorded beside a sure signal in the same look, whichever commit came first", async () => {
    const { s, at } = await corrected();
    gitIn(s.checkout, "revert", "--no-edit", at);
    const landed = squash(s);
    await s.start();
    expect(await resolutions(s)).toMatchObject([
      { commit: landed, note: mergedNote("main", landed), by: "runtime" },
    ]);
    expect(await nearMatches(s)).toEqual([]);
  });

  it("gives way to a better one that a running runner sees later, and not to a worse one", async () => {
    const s = await failedTask();
    commit(s.worktree, { [FILE]: text(42) });
    const ref = "refs/remotes/origin/main";
    const put = (changed: number) => {
      gitIn(s.checkout, "rm", "-q", "--ignore-unmatch", FILE);
      commit(s.checkout, { "n.txt": `${changed}\n` });
      const at = commit(s.checkout, {
        [FILE]: text(42, firstLines(changed)),
      });
      gitIn(s.checkout, "update-ref", ref, at);
      return at;
    };
    await withRunner(s, async ({ lines, said, morePasses }) => {
      const first = put(5);
      await said(
        `37 of 42 changed lines are in acme-test/app at ${first.slice(0, 12)}`,
      );
      put(9);
      await morePasses();
      const better = put(1);
      await said(
        `41 of 42 changed lines are in acme-test/app at ${better.slice(0, 12)}`,
      );
      expect(lines.filter((line) => line.includes("near match"))).toHaveLength(
        2,
      );
      // The answer names the commit, so one given for the first is not taken for the second.
      const late = await s.ofs(["resolve", s.taskId, "--confirm", first]);
      expect(late.code).toBe(2);
      expect(late.err).toContain(`that is ${better}`);
      await expectUnresolved(s);
    });
  });
});

describe("a look over its bounds", () => {
  it("says that the task was not judged, and claims nothing", async () => {
    const s = await failedTask();
    const files = Object.fromEntries(
      Array.from({ length: 101 }, (_, i) => [`f${i}.txt`, `${i}\n`]),
    );
    commit(s.worktree, files);
    commit(s.checkout, { ...files, "f0.txt": "corrected\n" });
    expect(await s.start()).toContain(
      `${s.taskId} not judged for a near match: the task changed 101 files, and at most 100 are compared`,
    );
    expect(await nearMatches(s)).toEqual([]);
    await expectUnresolved(s);
  });

  it("says so too when git cannot compare the change", async () => {
    const s = await failedTask({
      checkout: (dir) => void commit(dir, { [FILE]: text(12) }),
    });
    const blob = gitIn(s.checkout, "rev-parse", `HEAD:${FILE}`);
    commit(s.worktree, { [FILE]: text(12, firstLines(12)) });
    commit(s.checkout, { "other.txt": "other\n" });
    const folder = join(s.checkout, ".git", "objects", blob.slice(0, 2));
    rmSync(join(folder, blob.slice(2)));
    // git reads an unchanged file of the checkout in place of its object.
    writeFileSync(join(s.checkout, FILE), "edited\n");
    const said = await s.start();
    expect(said).toContain(
      `${s.taskId} not judged for a near match: git could not compare the task's change with its target`,
    );
    expect(said).not.toContain("cannot tell");
    expect(await nearMatches(s)).toEqual([]);
  });

  it("ends when the lines are more than it reads", async () => {
    const s = await failedTask();
    const long = "x".repeat(1024 * 1024);
    const big = (mark: string) =>
      Array.from({ length: 12 }, (_, i) => `${i}${long}\n`).join("") + mark;
    commit(s.worktree, { [FILE]: big("a\n") });
    commit(s.checkout, { [FILE]: big("b\n") });
    expect(await s.start()).toContain(
      "not judged for a near match: git did not list the changed lines within 8 MB and 2 minutes",
    );
    expect(await nearMatches(s)).toEqual([]);
    await expectUnresolved(s);
  });

  it("does not read the lines of more than 50 commits", async () => {
    const s = await failedTask();
    commit(s.worktree, { [FILE]: text(12) });
    for (let i = 0; i < 26; i += 1) {
      commit(s.checkout, { [FILE]: text(12, [i % 12]) });
      gitIn(s.checkout, "rm", "-q", FILE);
      gitIn(s.checkout, "commit", "-q", "-m", "away");
    }
    // The 26 that take the lines away again have the wrong size, so these are still compared.
    await s.start();
    expect(await nearMatches(s)).toMatchObject([{ matching: 11, total: 12 }]);
    for (let i = 0; i < 25; i += 1) {
      commit(s.checkout, { [FILE]: text(12, [i % 12]) });
      gitIn(s.checkout, "rm", "-q", FILE);
      gitIn(s.checkout, "commit", "-q", "-m", "away");
    }
    expect(await s.start()).toContain(
      "51 commits of the target could hold its work, and at most 50 are compared",
    );
    expect(await nearMatches(s)).toHaveLength(1);
  });

  it("records a bounded list, with the whole counts beside it", async () => {
    const s = await failedTask();
    commit(s.worktree, { [FILE]: text(100) });
    const others = Object.fromEntries(
      Array.from({ length: 25 }, (_, i) => [
        `extra-${i}.txt`,
        `${"y".repeat(300)}\n`.repeat(9),
      ]),
    );
    commit(s.checkout, { ...others, [FILE]: text(100, firstLines(30)) });
    await s.start();
    const [found] = await nearMatches(s);
    expect(found).toMatchObject({ matching: 70, total: 100, filesTotal: 26 });
    const files = z
      .array(
        z.object({
          path: z.string(),
          taskLines: z.number(),
          onlyTask: z.array(z.string()),
          targetLines: z.number(),
          onlyTarget: z.array(z.string()),
        }),
      )
      .parse(found?.["files"]);
    expect(files).toHaveLength(20);
    expect(files[0]).toMatchObject({ path: FILE, taskLines: 30 });
    expect(files[0]?.onlyTask).toHaveLength(20);
    const lines = files.flatMap((f) => [...f.onlyTask, ...f.onlyTarget]);
    expect(lines).toHaveLength(100);
    expect(Math.max(...lines.map((line) => line.length))).toBe(200);
    expect((await s.ofs(["show", s.taskId])).out).toContain(
      "and 6 more files that differ",
    );
  });
});
