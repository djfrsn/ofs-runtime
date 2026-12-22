/**
 * What a reviewer sees and who reviews, on inputs the end-to-end review tests do not give: a task
 * workspace without a commit, a task with several worktrees (one of them empty), a diff git cannot
 * compute, and escalation models on another adapter.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { factoryPaths, taskWorkspacePath } from "../../src/exec/home.js";
import * as registryGit from "../../src/registry/git.js";
import { gitDiff, renderDiff, taskDiff } from "../../src/review/diff.js";
import { chooseReviewer, reviewerCandidates } from "../../src/review/select.js";
import { copyGitFixture } from "../helpers/repo-template.js";
import { gitIn, useTemp } from "../runtime/helpers.js";

const temp = useTemp();

/** A repository with a base commit and a head commit that adds `greet.js`; returns both SHAs. */
function repoWithChange(dir: string) {
  copyGitFixture(dir, "review diff with one added file", (seed) => {
    gitIn(seed, "init", "-q", "-b", "main");
    writeFileSync(join(seed, "README.md"), "# app\n");
    gitIn(seed, "add", ".");
    gitIn(seed, "commit", "-q", "-m", "base");
    writeFileSync(join(seed, "greet.js"), "export const hi = 1;\n");
    gitIn(seed, "add", ".");
    gitIn(seed, "commit", "-q", "-m", "head");
  });
  return {
    base: gitIn(dir, "rev-parse", "HEAD^"),
    head: gitIn(dir, "rev-parse", "HEAD"),
  };
}

/** A workspace manifest entry of a task worktree. */
const entry = (repo: string, dir: string, baseCommit: string) => ({
  repo,
  dir,
  branch: "main",
  baseCommit,
});

/** The task's `workspace.prepared` payload for the same worktrees. */
const record = (
  entries: Array<ReturnType<typeof entry>>,
  baseCommit: string | null = null,
) => ({
  baseCommit,
  from: "prepare" as const,
  repos: entries.map((e) => ({
    repository: e.repo,
    dir: e.dir,
    branch: e.branch,
    baseCommit: e.baseCommit,
  })),
});

describe("the task's diff", () => {
  it("a git workspace without a commit has no diff, and says why", async () => {
    const cwd = temp("ws");
    gitIn(cwd, "init", "-q", "-b", "main");
    const paths = factoryPaths(
      { name: "f", root: temp("f") },
      { OFS_HOME: temp("home") },
    );
    const diff = await taskDiff(
      { cwd, git: true, baseCommit: "a".repeat(40) },
      paths,
      "t-diff01",
      record([], "a".repeat(40)),
    );
    expect(diff).toEqual({
      available: false,
      reason: "the task workspace has no HEAD commit",
      repos: [],
    });
    expect(renderDiff(diff, 1000).text).toBe(
      "No diff is available: the task workspace has no HEAD commit.",
    );
  });

  it("a task with several worktrees diffs each one; a logged worktree that is gone or has no commit is an error", async () => {
    const paths = factoryPaths(
      { name: "f", root: temp("f") },
      { OFS_HOME: temp("home") },
    );
    const taskDir = taskWorkspacePath(paths, "t-diff02");
    const app = repoWithChange(join(taskDir, "app"));
    const lib = repoWithChange(join(taskDir, "lib"));
    mkdirSync(join(taskDir, "empty"));
    gitIn(join(taskDir, "empty"), "init", "-q", "-b", "main");
    const both = [
      entry("example-org/app", "app", app.base),
      entry("example-org/lib", "lib", lib.base),
    ];
    const manifest = join(taskDir, ".ofs-workspace.json");
    const ws = { cwd: taskDir, git: false, baseCommit: null };
    writeFileSync(manifest, JSON.stringify({ repos: both }));
    const diff = await taskDiff(ws, paths, "t-diff02", record(both));
    expect(diff.available).toBe(true);
    expect(diff.repos.map((r) => [r.repository, r.base, r.head])).toEqual([
      ["example-org/app", app.base, app.head],
      ["example-org/lib", lib.base, lib.head],
    ]);
    expect(diff.repos[0]?.files).toEqual([
      { path: "greet.js", added: 1, removed: 0 },
    ]);
    expect(renderDiff(diff, 10_000).text).toContain(
      `Repository example-org/app: git diff ${app.base.slice(0, 12)}..${app.head.slice(0, 12)}`,
    );

    const gone = [...both, entry("example-org/gone", "gone", "d".repeat(40))];
    writeFileSync(manifest, JSON.stringify({ repos: gone }));
    await expect(taskDiff(ws, paths, "t-diff02", record(gone))).rejects.toThrow(
      `the worktree of example-org/gone at ${join(taskDir, "gone")} is gone`,
    );
    const empty = [
      ...both,
      entry("example-org/empty", "empty", "c".repeat(40)),
    ];
    writeFileSync(manifest, JSON.stringify({ repos: empty }));
    await expect(
      taskDiff(ws, paths, "t-diff02", record(empty)),
    ).rejects.toThrow("the worktree of example-org/empty");
  });

  it("a diff git cannot compute is an error that names the commits", async () => {
    const dir = temp("repo");
    const { head } = repoWithChange(dir);
    await expect(gitDiff(dir, "e".repeat(40), head)).rejects.toThrow(
      `git diff ${"e".repeat(12)} ${head.slice(0, 12)} failed: `,
    );
  });

  it("a diff that is not available for no stated reason says so", () => {
    expect(renderDiff({ available: false, repos: [] }, 100).text).toBe(
      "No diff is available: unknown reason.",
    );
  });
});

describe("Git patch and file statistics", () => {
  it("keeps the exact patch and counts for empty, text and binary changes", async () => {
    const dir = temp("repo");
    const { head } = repoWithChange(dir);
    expect(await gitDiff(dir, head, head)).toEqual({ text: "", files: [] });
    writeFileSync(join(dir, "a file.bin"), Buffer.from([0, 1, 2]));
    writeFileSync(join(dir, "greet.js"), "one\n\nthree\n");
    gitIn(dir, "add", ".");
    gitIn(dir, "commit", "-q", "-m", "mixed");
    const diff = await gitDiff(dir, head, "HEAD");
    expect(diff.text).toBe(
      await registryGit.gitOk(dir, [
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-renames",
        head,
        "HEAD",
      ]),
    );
    expect(diff.files).toEqual([
      { path: "a file.bin", added: 0, removed: 0 },
      { path: "greet.js", added: 3, removed: 1 },
    ]);
  });

  it("falls back to separate buffers only for output overflow or an unknown layout", async () => {
    const dir = temp("repo");
    const { base, head } = repoWithChange(dir);
    const expected = await gitDiff(dir, base, head);
    const overflow = Object.assign(new Error("stdout too large"), {
      code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
    });
    // Inject the buffer failure without allocating a 16 MiB patch on every run.
    // All reads after the injected failure use the real repository.
    const run = vi.spyOn(registryGit, "git");
    try {
      run.mockRejectedValueOnce(overflow);
      expect(await gitDiff(dir, base, head)).toEqual(expected);
      run.mockResolvedValueOnce({
        code: 0,
        stdout: "no separator",
        stderr: "",
      });
      expect(await gitDiff(dir, base, head)).toEqual(expected);
      const failure = Object.assign(new Error("cannot start Git"), {
        code: "EACCES",
      });
      run.mockRejectedValueOnce(failure);
      await expect(gitDiff(dir, base, head)).rejects.toBe(failure);
    } finally {
      run.mockRestore();
    }
  });

  it("reports failed patch and statistics reads after a fallback", async () => {
    const run = vi.spyOn(registryGit, "git");
    const unknown = { code: 0, stdout: "unknown layout", stderr: "" };
    const failed = { code: 1, stdout: "", stderr: "read failed" };
    try {
      run.mockResolvedValueOnce(unknown).mockResolvedValueOnce(failed);
      await expect(gitDiff(".", "base", "head")).rejects.toThrow(
        "git diff base head failed: read failed",
      );
      run
        .mockResolvedValueOnce(unknown)
        .mockResolvedValueOnce({ ...unknown, stdout: "patch" })
        .mockResolvedValueOnce(failed);
      await expect(gitDiff(".", "base", "head")).rejects.toThrow(
        "git diff --numstat failed: read failed",
      );
    } finally {
      run.mockRestore();
    }
  });
});

describe("choosing the reviewer", () => {
  it("at high risk, an escalation on another adapter has that adapter's family and its own reasoning level", () => {
    const [c] = reviewerCandidates(
      {
        adapter: "claude-code",
        model: "sonnet",
        family: "house",
        escalation: {
          adapter: "codex",
          model: "gpt-x",
          reasoningLevel: "high",
        },
      },
      { type: "fake", model: "fake-model-1" },
      "high",
    );
    expect(c).toEqual({
      adapter: "codex",
      model: "gpt-x",
      family: "openai",
      reasoningLevel: "high",
      escalated: true,
      escalationMissing: false,
    });
  });

  it("there is no reviewer to choose from no candidate", () => {
    expect(() =>
      chooseReviewer([], { adapter: "fake", model: "m", family: "fake" }),
    ).toThrow("no reviewer candidate");
  });
});
