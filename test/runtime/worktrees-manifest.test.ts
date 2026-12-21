/**
 * The worktrees recorded for a task, read from its workspace manifest: a manifest that is not
 * JSON or has a corrupt entry gives no worktrees (never a crash); a recorded worktree that was
 * removed, or is not a git checkout, is listed without a head commit.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  removeTaskWorktrees,
  taskWorktrees,
} from "../../src/registry/task-worktrees.js";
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

  it("a worktree of a checkout whose git directory is elsewhere names the checkout, not that directory", () => {
    // `git init --separate-git-dir` keeps the metadata outside the checkout, so the folder of the
    // common git directory is not the checkout at all: the work tree is what a reader must name.
    const checkout = temp("separate-checkout");
    const metadata = join(temp("separate-git"), ".git");
    gitIn(
      checkout,
      "init",
      "-q",
      "-b",
      "main",
      `--separate-git-dir=${metadata}`,
    );
    writeFileSync(join(checkout, "a.txt"), "a\n");
    gitIn(checkout, "add", ".");
    gitIn(checkout, "commit", "-q", "-m", "one");
    const head = gitIn(checkout, "rev-parse", "HEAD");
    // The task's worktree is a git worktree of that checkout, as the runtime makes them, and the
    // manifest records the checkout the runtime was given.
    const dir = taskDir(
      JSON.stringify({ repos: [entry("app", { checkout })] }),
    );
    gitIn(
      checkout,
      "worktree",
      "add",
      "-q",
      "-b",
      "ofs/t-abc",
      join(dir, "app"),
    );
    const [w] = taskWorktrees(dir);
    expect(w?.present).toBe(true);
    // The recorded path verifies against the worktree (one common git directory), so it is used;
    // the folder of that git directory is not the checkout here and is never reported as one.
    expect(w?.checkout).toBe(checkout);
    expect(w?.checkout).not.toBe(dirname(metadata));
    expect(w?.headCommit).toBe(head);
  });

  it("drops a recorded checkout that is not the present worktree's own repository", () => {
    const checkout = temp("right-checkout");
    gitIn(checkout, "init", "-q", "-b", "main");
    writeFileSync(join(checkout, "a.txt"), "a\n");
    gitIn(checkout, "add", ".");
    gitIn(checkout, "commit", "-q", "-m", "one");
    // Another repository entirely, which an edited manifest names instead.
    const elsewhere = temp("other-checkout");
    gitIn(elsewhere, "init", "-q", "-b", "main");
    const dir = taskDir(
      JSON.stringify({ repos: [entry("app", { checkout: elsewhere })] }),
    );
    gitIn(
      checkout,
      "worktree",
      "add",
      "-q",
      "-b",
      "ofs/t-abc",
      join(dir, "app"),
    );
    const [w] = taskWorktrees(dir);
    expect(w?.present).toBe(true);
    // The two share no common git directory, so the path is dropped: `ofs show` reads the head in
    // the worktree itself and `ofs clean` removes it there.
    expect(w?.checkout).toBeUndefined();
    expect(w?.headCommit).toBe(gitIn(checkout, "rev-parse", "ofs/t-abc"));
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
