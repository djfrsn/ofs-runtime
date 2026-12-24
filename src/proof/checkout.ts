/**
 * Clean checkouts for proofs: a detached temporary git worktree of one commit, never the agent's
 * working tree. Created under the factory's state folder and removed afterwards (also when the
 * proof throws). A checkout left behind by a crashed run is removed before its path is used again.
 * `git worktree prune` is never run: the user's own worktree records are not touched.
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { git, refId, type GitResult } from "../registry/git.js";

const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];

export class CheckoutError extends Error {}

/** Runs `git worktree` in its turn; loaded when a proof needs it, not with every factory. */
async function worktree(
  repoDir: string,
  args: readonly string[],
): Promise<GitResult> {
  const { worktreeCommand } = await import("../registry/worktree-command.js");
  return worktreeCommand(repoDir, () => [...NO_HOOKS, "worktree", ...args]);
}

/** The commit `dir` is on. */
export async function headOf(dir: string): Promise<string> {
  const sha = await refId(dir, "HEAD");
  if (sha === undefined || !/^[0-9a-f]{40,64}$/.test(sha))
    throw new CheckoutError(`cannot read the head commit in ${dir}`);
  return sha;
}

/**
 * `--force` twice: git keeps a checkout locked while it makes it, and leaves it so when it is
 * killed. The folder is the proof's own and nobody works in it, so its lock goes with it.
 */
const FORCE = ["--force", "--force"];

/** Removes a proof checkout (registered or not). */
async function removeCheckout(repoDir: string, path: string): Promise<void> {
  if (existsSync(path)) await worktree(repoDir, ["remove", ...FORCE, path]);
  rmSync(path, { recursive: true, force: true });
}

/** Runs `fn` in a fresh detached worktree of `commit` at `path`, then removes it. */
export async function withCheckout<T>(
  repoDir: string,
  commit: string,
  path: string,
  fn: (dir: string) => Promise<T>,
): Promise<T> {
  await removeCheckout(repoDir, path);
  mkdirSync(dirname(path), { recursive: true });
  // The path may still be registered by a checkout a crashed run left behind.
  const added = await worktree(repoDir, [
    "add",
    "--detach",
    ...FORCE,
    path,
    commit,
  ]);
  if (added.code !== 0) {
    throw new CheckoutError(
      `could not check out ${commit.slice(0, 12)} for a proof: ${added.stderr.trim().split("\n").slice(-2).join(" ")}`,
    );
  }
  try {
    return await fn(path);
  } finally {
    await removeCheckout(repoDir, path);
  }
}

/** Lays the `commit` version of `files` over the checkout in `dir`. Returns the files missing at that commit. */
export async function overlay(
  dir: string,
  commit: string,
  files: readonly string[],
): Promise<string[]> {
  const missing: string[] = [];
  for (const file of files) {
    const exists = await git(dir, ["cat-file", "-e", `${commit}:${file}`]);
    if (exists.code !== 0) missing.push(file);
  }
  if (missing.length > 0) return missing;
  const r = await git(dir, [...NO_HOOKS, "checkout", commit, "--", ...files]);
  if (r.code !== 0)
    throw new CheckoutError(
      `could not lay the test files of ${commit.slice(0, 12)} over the base checkout: ${r.stderr.trim()}`,
    );
  return [];
}

export interface ChangedFile {
  /** `A` added, `M` modified, `D` deleted, `T` type change. */
  status: string;
  path: string;
}

/** Files changed between two commits (renames as delete plus add). */
export async function changedFiles(
  dir: string,
  base: string,
  head: string,
  paths: readonly string[] = [],
): Promise<ChangedFile[]> {
  const r = await git(dir, [
    "diff",
    "--name-status",
    "--no-renames",
    "-z",
    base,
    head,
    ...(paths.length > 0 ? ["--", ...paths] : []),
  ]);
  if (r.code !== 0)
    throw new CheckoutError(
      `git diff ${base.slice(0, 12)}..${head.slice(0, 12)} failed: ${r.stderr.trim()}`,
    );
  const parts = r.stdout.split("\0").filter((p) => p !== "");
  const out: ChangedFile[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2)
    out.push({
      status: (parts[i] as string).slice(0, 1),
      path: parts[i + 1] as string,
    });
  return out;
}

/** Restores one file of the checkout in `dir` to its version at `commit` (deletes it when absent there). */
export async function restoreFile(
  dir: string,
  commit: string,
  file: ChangedFile,
): Promise<void> {
  if (file.status === "A") {
    rmSync(join(dir, file.path), { force: true });
    return;
  }
  const r = await git(dir, [...NO_HOOKS, "checkout", commit, "--", file.path]);
  if (r.code !== 0)
    throw new CheckoutError(
      `could not restore ${file.path} to ${commit.slice(0, 12)}: ${r.stderr.trim()}`,
    );
}

/** Back to the checked-out commit: tracked files reset, untracked files removed (ignored files kept). */
export async function resetCheckout(dir: string): Promise<void> {
  await git(dir, ["reset", "-q", "--hard"]);
  await git(dir, ["clean", "-fdq"]);
}
