/**
 * A worktree and a commit that `repo-again.ts` puts into a repository as files are what git takes
 * for its own, and `refOf` says what git says.
 */
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";
import {
  commitAgain,
  headRef,
  putOn,
  refOf,
  worktreeAgain,
} from "./repo-again.js";
import { copyCheckout, copyRemote } from "./repo-template.js";

const temp = useTemp();
const SEED = { "README.md": "demo\n" };
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();

/** A task's worktree with a commit of two files, whose commit is then on the remote's `main`. */
function made() {
  const dir = temp("again");
  const remote = copyRemote(join(dir, "origin.git"), SEED);
  const work = copyCheckout(join(dir, "work"), SEED, remote);
  const tree = join(dir, "task");
  worktreeAgain(work, tree, "ofs/task", "refs/remotes/origin/main");
  const id = commitAgain(tree, { "a.txt": "a\n", "in/b.txt": "b\n" }, "Add");
  putOn(remote, tree);
  return { remote, work, tree, id };
}

it("makes the second as git made the first, without starting git", () => {
  const first = made();
  const path = process.env["PATH"];
  let second: ReturnType<typeof made>;
  try {
    // No program is found from here on, so a git that was started would fail.
    process.env["PATH"] = "";
    second = made();
  } finally {
    process.env["PATH"] = path;
  }
  expect(second.id).toBe(first.id);
  // The runtime reads what moved `HEAD` from its log (src/deliver/pushed.ts).
  const moves = (tree: string) =>
    ["HEAD", "ofs/task"].map((name) =>
      git(tree, "reflog", "--format=%H %gs", name),
    );
  expect(moves(first.tree)[0]).toContain(`${first.id} commit: Add`);
  expect(moves(second.tree)).toEqual(moves(first.tree));

  for (const { remote, work, tree, id } of [first, second]) {
    expect(git(tree, "status", "--porcelain", "--branch")).toBe(
      "## ofs/task...origin/main [ahead 1]",
    );
    expect(git(tree, "ls-files")).toBe("README.md\na.txt\nin/b.txt");
    expect(git(work, "worktree", "list", "--porcelain")).toContain(
      `HEAD ${id}\nbranch refs/heads/ofs/task`,
    );
    // Every object that is named is there and whole.
    git(remote, "fsck", "--strict", "--no-dangling");
    expect(git(remote, "log", "--format=%s", "main")).toBe("Add\ninitial");
    expect([refOf(tree), headRef(tree)]).toEqual([id, "refs/heads/ofs/task"]);
    expect(refOf(remote, "refs/heads/main")).toBe(id);
  }

  // The next commit of the second is git's own, on what was put there.
  const { work, tree, id } = second;
  git(tree, "rm", "-q", "a.txt");
  git(tree, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "On");
  expect(git(tree, "rev-parse", "HEAD^")).toBe(id);
  git(tree, "checkout", "-q", "--detach");
  expect(headRef(tree)).toBe("");
  git(work, "pack-refs", "--all", "--prune");
  for (const name of ["refs/heads/ofs/task", "refs/remotes/origin/HEAD"])
    expect(refOf(tree, name)).toBe(git(tree, "rev-parse", name));
  expect(() => refOf(tree, "refs/heads/none")).toThrow("has no ref");
});
