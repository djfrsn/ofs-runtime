/**
 * What a reviewer sees and who reviews, on inputs the end-to-end review tests do not give: a task
 * workspace without a commit, a task with several worktrees (one of them empty), a diff git cannot
 * compute, and escalation models on another adapter.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factoryPaths, taskWorkspacePath } from "../../src/exec/home.js";
import { gitDiff, renderDiff, taskDiff } from "../../src/review/diff.js";
import { chooseReviewer, reviewerCandidates } from "../../src/review/select.js";
import { gitIn, useTemp } from "../runtime/helpers.js";

const temp = useTemp();

/** A repository with a base commit and a head commit that adds `greet.js`; returns both SHAs. */
function repoWithChange(dir: string) {
  mkdirSync(dir, { recursive: true });
  gitIn(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "README.md"), "# app\n");
  gitIn(dir, "add", ".");
  gitIn(dir, "commit", "-q", "-m", "base");
  const base = gitIn(dir, "rev-parse", "HEAD");
  writeFileSync(join(dir, "greet.js"), "export const hi = 1;\n");
  gitIn(dir, "add", ".");
  gitIn(dir, "commit", "-q", "-m", "head");
  return { base, head: gitIn(dir, "rev-parse", "HEAD") };
}

/** A workspace manifest entry of a task worktree. */
const entry = (repo: string, dir: string, baseCommit: string) => ({
  repo,
  dir,
  branch: "main",
  baseCommit,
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

  it("a task with several worktrees diffs each one with a commit, and skips one without", async () => {
    const paths = factoryPaths(
      { name: "f", root: temp("f") },
      { OFS_HOME: temp("home") },
    );
    const taskDir = taskWorkspacePath(paths, "t-diff02");
    const app = repoWithChange(join(taskDir, "app"));
    mkdirSync(join(taskDir, "empty"));
    gitIn(join(taskDir, "empty"), "init", "-q", "-b", "main");
    writeFileSync(
      join(taskDir, ".ofs-workspace.json"),
      JSON.stringify({
        repos: [
          entry("example-org/app", "app", app.base),
          entry("example-org/empty", "empty", "c".repeat(40)),
          entry("example-org/gone", "gone", "d".repeat(40)),
        ],
      }),
    );
    const diff = await taskDiff(
      { cwd: taskDir, git: false, baseCommit: null },
      paths,
      "t-diff02",
    );
    expect(diff.available).toBe(true);
    expect(diff.repos.map((r) => [r.repository, r.base, r.head])).toEqual([
      ["example-org/app", app.base, app.head],
    ]);
    expect(diff.repos[0]?.files).toEqual([
      { path: "greet.js", added: 1, removed: 0 },
    ]);
    expect(renderDiff(diff, 10_000).text).toContain(
      `Repository example-org/app: git diff ${app.base.slice(0, 12)}..${app.head.slice(0, 12)}`,
    );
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
