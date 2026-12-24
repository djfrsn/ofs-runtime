/**
 * The git side of the guard by result (285): the state of a task's worktrees before a turn
 * that may not change them, what the turn changed, and putting them back.
 *
 * A clean worktree costs one `git status` before the turn and one after it. A worktree that already
 * had changes (`x-ofs.defaults.commit: off`, or a stage that left some) is also written as a git
 * tree object, through a temporary index, so its exact content can be compared and put back; its
 * untracked files are in that tree, so they survive. Ignored files are never looked at: they are
 * not what the runtime commits.
 */
import { randomUUID } from "node:crypto";
import { rmdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { TreeChange, TreeSnapshot } from "../exec/turn-guard-types.js";
import type { LockAsk } from "./git-lock-types.js";
import { git, realPath, UNTRANSLATED, type GitResult } from "./git.js";

/** One worktree of a task: its repository, its folder relative to the task folder, and where it is. */
export interface GuardedWorktree {
  repository: string;
  dir: string;
  path: string;
  /** How a command that meets a lock file goes on (`git-locks.ts`). */
  locks?: LockAsk | undefined;
}

/** The tree of a repository with no commit (git's empty tree, SHA-1). */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
/** How many paths a change lists in the log. */
const MAX_FILES = 100;

interface Status {
  head: string | null;
  branch: string | null;
  /** Tracked changes or untracked files (ignored files do not count). */
  dirty: boolean;
}

/** Runs git in a worktree, and again once a lock that stopped it is free. */
async function gitIn(
  { path, locks }: GuardedWorktree,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
): Promise<GitResult> {
  const once = () => git(path, args, 60_000, { ...UNTRANSLATED, ...env });
  if (locks === undefined) return once();
  const { throughLocks } = await import("./git-locks.js");
  return throughLocks({ dir: path, own: true }, locks, once);
}

/** Runs git in a worktree; its standard output, or an error with git's own message. */
async function run(
  w: GuardedWorktree,
  args: readonly string[],
  env: Readonly<Record<string, string>> = {},
): Promise<string> {
  const { path } = w;
  const result = await gitIn(w, args, env);
  if (result.code !== 0) {
    const message =
      result.stderr.trim().split("\n").slice(-2).join(" ") ||
      `exit ${result.code}`;
    throw new Error(`git ${args[0] ?? ""} in ${path} failed: ${message}`);
  }
  return result.stdout;
}

/** HEAD, the branch and whether anything changed, in one call. */
async function status(w: GuardedWorktree): Promise<Status> {
  const out = await run(w, [
    "status",
    "--porcelain=v2",
    "--branch",
    "-z",
    "--untracked-files=all",
  ]);
  const found: Status = { head: null, branch: null, dirty: false };
  for (const record of out.split("\0")) {
    if (record === "") continue;
    if (record.startsWith("# branch.oid ")) {
      const oid = record.slice("# branch.oid ".length);
      found.head = oid === "(initial)" ? null : oid;
    } else if (record.startsWith("# branch.head ")) {
      const name = record.slice("# branch.head ".length);
      found.branch = name === "(detached)" ? null : name;
    } else if (!record.startsWith("# ")) found.dirty = true;
  }
  return found;
}

/** The tree object of the worktree's whole content (tracked and untracked, not ignored), through a temporary index. */
async function contentTree(
  w: GuardedWorktree,
  head: string | null,
): Promise<string> {
  const env = { GIT_INDEX_FILE: join(tmpdir(), `ofs-guard-${randomUUID()}`) };
  try {
    await run(w, head ? ["read-tree", head] : ["read-tree", "--empty"], env);
    await run(w, ["add", "-A"], env);
    return (await run(w, ["write-tree"], env)).trim();
  } finally {
    rmSync(env.GIT_INDEX_FILE, { force: true });
  }
}

/** The tree object of the index, or undefined when it cannot be written (a conflict in progress). */
async function indexTree(w: GuardedWorktree): Promise<string | undefined> {
  const result = await gitIn(w, ["write-tree"]);
  return result.code === 0 ? result.stdout.trim() : undefined;
}

function treeOf(head: string | null): string {
  return head ? `${head}^{tree}` : EMPTY_TREE;
}

/** The state of one worktree before a turn. */
async function snapshotOne(w: GuardedWorktree): Promise<TreeSnapshot> {
  const st = await status(w);
  const snapshot: TreeSnapshot = {
    repository: w.repository,
    dir: w.dir,
    head: st.head,
    branch: st.branch,
  };
  if (!st.dirty) return snapshot;
  snapshot.tree = await contentTree(w, st.head);
  const index = await indexTree(w);
  if (index !== undefined) snapshot.index = index;
  return snapshot;
}

export async function snapshotTrees(
  worktrees: readonly GuardedWorktree[],
): Promise<TreeSnapshot[]> {
  const out: TreeSnapshot[] = [];
  for (const w of worktrees) out.push(await snapshotOne(w));
  return out;
}

/** The content tree after the turn, or undefined when nothing changed since `before`. */
async function afterTree(
  w: GuardedWorktree,
  before: TreeSnapshot,
  st: Status,
): Promise<string | undefined> {
  const moved = st.head !== before.head || st.branch !== before.branch;
  // The cheap case: clean before, and HEAD, the branch and the status unchanged.
  if (before.tree === undefined && !moved && !st.dirty) return undefined;
  const tree = st.dirty ? await contentTree(w, st.head) : treeOf(st.head);
  if (before.tree === undefined || moved) return tree;
  const index = await indexTree(w);
  return tree === before.tree && index === before.index ? undefined : tree;
}

/** The patch from `from` to `to`; a note in its place when git cannot give it. */
async function patchOf(
  w: GuardedWorktree,
  from: string,
  to: string,
): Promise<string> {
  try {
    return await run(w, ["diff", "--binary", "--no-color", from, to]);
  } catch (error) {
    return `(the patch could not be read: ${error instanceof Error ? error.message : String(error)})`;
  }
}

async function changeOf(
  w: GuardedWorktree,
  before: TreeSnapshot,
): Promise<TreeChange | undefined> {
  const st = await status(w);
  const after = await afterTree(w, before, st);
  if (after === undefined) return undefined;
  const from = before.tree ?? treeOf(before.head);
  const names = (await run(w, ["diff", "--name-only", "-z", from, after]))
    .split("\0")
    .filter((p) => p !== "");
  return {
    repository: w.repository,
    dir: w.dir,
    headBefore: before.head,
    headAfter: st.head,
    branchBefore: before.branch,
    branchAfter: st.branch,
    files: names.slice(0, MAX_FILES),
    fileCount: names.length,
    patch: await patchOf(w, from, after),
  };
}

/** What changed in each worktree since `before`; a worktree with no snapshot is not looked at. */
export async function treeChanges(
  worktrees: readonly GuardedWorktree[],
  before: readonly TreeSnapshot[],
): Promise<TreeChange[]> {
  const out: TreeChange[] = [];
  for (const w of worktrees) {
    const snapshot = before.find((s) => s.dir === w.dir);
    if (snapshot === undefined) continue;
    const change = await changeOf(w, snapshot);
    if (change !== undefined) out.push(change);
  }
  return out;
}

/** Removes `file` (relative to `root`) and the folders it leaves empty, never `root` itself. */
function removeUntracked(root: string, file: string): void {
  const target = resolve(root, file);
  rmSync(target, { force: true });
  for (let dir = dirname(target); dir.length > root.length; ) {
    try {
      rmdirSync(dir);
    } catch {
      return;
    }
    dir = dirname(dir);
  }
}

/** Puts HEAD and the branch back where they were. */
async function restoreHead(
  w: GuardedWorktree,
  before: TreeSnapshot,
): Promise<void> {
  const st = await status(w);
  if (before.branch !== null && st.branch !== before.branch)
    await run(w, ["symbolic-ref", "HEAD", `refs/heads/${before.branch}`]);
  if (before.branch === null && st.branch !== null && before.head !== null)
    await run(w, ["update-ref", "--no-deref", "HEAD", before.head]);
  if (before.head !== null)
    await run(w, ["reset", "-q", "--soft", before.head]);
}

async function restoreOne(
  w: GuardedWorktree,
  before: TreeSnapshot,
): Promise<void> {
  await restoreHead(w, before);
  const target = before.tree ?? treeOf(before.head);
  // The worktree and the index become `target`: changed and deleted files come back, files the
  // turn added to the index go. Files the turn created untracked are left, and removed next.
  await run(w, ["read-tree", "-u", "--reset", target]);
  const root = realPath(w.path);
  const created = await run(w, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
  ]);
  for (const file of created.split("\0").filter((p) => p !== ""))
    removeUntracked(root, file);
  // The index as it was: what was untracked before the turn is untracked again.
  await run(w, ["read-tree", before.index ?? target]);
  const st = await status(w);
  if (
    st.head !== before.head ||
    st.branch !== before.branch ||
    (before.tree === undefined && st.dirty)
  )
    throw new Error(
      `the worktree ${w.dir} of ${w.repository || "the task"} is not as it was before the turn after putting it back`,
    );
}

/** Puts each worktree back as `before` holds it. */
export async function restoreTrees(
  worktrees: readonly GuardedWorktree[],
  before: readonly TreeSnapshot[],
): Promise<void> {
  for (const w of worktrees) {
    const snapshot = before.find((s) => s.dir === w.dir);
    if (snapshot !== undefined) await restoreOne(w, snapshot);
  }
}
