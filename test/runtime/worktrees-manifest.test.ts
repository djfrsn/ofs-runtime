/**
 * The worktrees recorded for a task, read from its workspace manifest: a manifest that is not
 * JSON or has a corrupt entry gives no worktrees (never a crash); a recorded worktree that was
 * removed, or is not a git checkout, is listed without a head commit.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  removeTaskWorktrees,
  taskWorktrees,
} from "../../src/registry/worktrees.js";
import { gitIn, makeRepo, useTemp } from "./helpers.js";

const temp = useTemp();
const MANIFEST = ".ofs-workspace.json";

function taskDir(manifest: string): string {
  const dir = temp("task");
  writeFileSync(join(dir, MANIFEST), manifest);
  return dir;
}

const entry = (dir: string, extra: Record<string, string> = {}) => ({
  repo: "example-test/app",
  dir,
  branch: "ofs/t-abc",
  baseCommit: "a".repeat(40),
  ...extra,
});

describe("a task's workspace manifest", () => {
  it("a task folder without a manifest has no worktrees", () => {
    expect(taskWorktrees(temp("task"))).toEqual([]);
  });

  it("a manifest that is not JSON gives no worktrees", () => {
    expect(taskWorktrees(taskDir("{ repos: ["))).toEqual([]);
  });

  it("a manifest with a corrupt entry gives no worktrees", () => {
    const manifest = {
      repos: [entry("app"), { repo: "example-test/b", dir: 7 }],
    };
    expect(taskWorktrees(taskDir(JSON.stringify(manifest)))).toEqual([]);
  });

  it("a recorded worktree that was removed is listed as not present, without a head commit", () => {
    const dir = taskDir(JSON.stringify({ repos: [entry("gone")] }));
    expect(taskWorktrees(dir)).toEqual([
      {
        repository: "example-test/app",
        path: join(dir, "gone"),
        present: false,
        branch: "ofs/t-abc",
        baseCommit: "a".repeat(40),
      },
    ]);
  });

  it("a recorded folder that is not a git checkout has no checkout and no head commit", () => {
    const dir = taskDir(JSON.stringify({ repos: [entry("plain")] }));
    mkdirSync(join(dir, "plain"));
    const [w] = taskWorktrees(dir);
    expect(w?.present).toBe(true);
    expect(w?.checkout).toBeUndefined();
    expect(w?.headCommit).toBeUndefined();
  });

  it("the checkout a manifest records is kept, and the branch's head is read from it", () => {
    const checkout = temp("checkout");
    gitIn(checkout, "init", "-q", "-b", "ofs/t-abc");
    writeFileSync(join(checkout, "a.txt"), "a\n");
    gitIn(checkout, "add", ".");
    gitIn(checkout, "commit", "-q", "-m", "one");
    const head = gitIn(checkout, "rev-parse", "HEAD");
    const dir = taskDir(
      JSON.stringify({ repos: [entry("app", { checkout })] }),
    );
    const [w] = taskWorktrees(dir);
    expect(w?.checkout).toBe(checkout);
    expect(w?.present).toBe(false);
    expect(w?.headCommit).toBe(head);
  });

  it("removes a worktree described by a manifest that predates checkout paths", async () => {
    const checkout = makeRepo(
      temp("checkout"),
      "https://github.com/example-test/app.git",
    );
    const head = gitIn(checkout, "rev-parse", "HEAD");
    const manifest = entry("app", { baseCommit: head });
    const dir = taskDir(JSON.stringify({ repos: [manifest] }));
    const path = join(dir, manifest.dir);
    gitIn(checkout, "worktree", "add", "-b", manifest.branch, path);

    expect(await removeTaskWorktrees(dir)).toEqual([
      {
        repository: manifest.repo,
        path,
        branch: manifest.branch,
        result: "removed",
      },
    ]);
    expect(existsSync(path)).toBe(false);
    expect(gitIn(checkout, "rev-parse", manifest.branch)).toBe(head);
  });
});
