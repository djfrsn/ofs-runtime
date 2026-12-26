/**
 * The move of the task's branch to a merge the target sync made (`x-ofs.deliver.sync`,
 * docs/delivery.md), once the event naming the merge is in the log. It touches no other branch
 * and no file git does not track, and it never resets anything.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { taskWorkspacePath } from "../exec/home.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { readRef, type RefAnswer } from "../registry/git-files.js";
import type { LockAsk } from "../registry/git-lock-types.js";
import {
  revParse,
  safeGitIn,
  syncRefused,
  tools,
  type Git,
  type GitAsk,
} from "./sync-git.js";

/** What came of a move of the branch to a merge; empty when it moved or was left alone. */
export interface Advance {
  /** git refused to overwrite these files it does not track: the work goes through `rework`. */
  blocked?: string[];
  /** The move failed for another reason, in the runtime's words: the attempt is rejected. */
  failed?: string;
}

/** A move as `advanceToMerge` makes it: the merge, its first parent, and the task's branch. */
interface Move {
  from: string;
  to: string;
  ref: string;
  branch: string;
  signal?: AbortSignal | undefined;
}

/**
 * Moves the task's branch to a merge the log names (`from` is its first parent), and only when the
 * worktree is on the task's branch, at `from`, with no change to a tracked file. Three steps, none
 * of which can touch another branch: the files move by a checkout of the merge with HEAD detached
 * (`--no-overwrite-ignore`, so git itself refuses to overwrite a file it does not track there,
 * ignored ones included); the task's branch moves by `update-ref` only while it is still at `from`;
 * HEAD is then attached to it again.
 *
 * Safe to repeat, from wherever a stop left it: at `to` already and on the branch, nothing is
 * done; with HEAD detached at the merge — a stop after the checkout — the branch is moved if it is
 * still at `from`, and HEAD attached to it again. A branch switched to in the meantime, or HEAD
 * anywhere else, is left where it is, and the delivery's candidate check refuses what it finds.
 *
 * A refusal over files in the way is `blocked`, with those files, for `rework`; any other failure
 * (a branch that moved meanwhile) is `failed`, with git's exit code and none of its words. Nothing
 * is reset. A run cancelled before the branch moves goes back to the branch.
 *
 * With `locks`, a lock of the worktree is waited for before the files move, since git moves the
 * files before it finds HEAD locked, and each step goes on once a lock it met is free
 * (`src/registry/git-locks.ts`). Without them a lock is a failure like any other.
 */
export async function advanceToMerge(
  ask: GitAsk & {
    from: string;
    to: string;
    signal?: AbortSignal | undefined;
    locks?: LockAsk | undefined;
  },
): Promise<Advance> {
  const tool = tools(ask);
  const [repo, ...more] = workspaceRecord(ask.events)?.repos ?? [];
  if (tool === undefined || repo === undefined || more.length > 0) return {};
  const dir = join(taskWorkspacePath(ask.paths, ask.taskId), repo.dir);
  const safe = await safeGitIn(tool, dir);
  if ("refused" in safe) return { failed: syncRefused(safe.refused) };
  const git = await waitingGit(safe.git, dir, ask.locks);
  const move: Move = {
    from: ask.from,
    to: ask.to,
    ref: `refs/heads/${repo.branch}`,
    branch: repo.branch,
    signal: ask.signal,
  };
  const { id: head, target: on } =
    readRef(dir, "HEAD") ?? (await askedHead(git));
  if (on !== undefined)
    return on === move.ref && head === move.from ? begin(git, dir, move) : {};
  // HEAD is detached: only the state a stopped move left is taken up again.
  if (head !== move.to) return {};
  const branchAt = (
    readRef(dir, move.ref) ?? { id: await revParse(git, move.ref) }
  ).id;
  if (branchAt === move.from) return finish(git, move);
  return branchAt === move.to ? attach(git, move) : {};
}

/** What `HEAD` names, asked of git where its files do not say (`git-files.ts`). */
async function askedHead(git: Git): Promise<RefAnswer> {
  const id = await revParse(git, "HEAD");
  const on = await git(["symbolic-ref", "--quiet", "HEAD"]);
  const answer: RefAnswer = {};
  if (id !== undefined) answer.id = id;
  if (on.code === 0) answer.target = on.stdout.trim();
  return answer;
}

/** `git` that goes on once a lock it met is free, after the locks there are now were. */
async function waitingGit(
  git: Git,
  dir: string,
  locks: LockAsk | undefined,
): Promise<Git> {
  if (locks === undefined) return git;
  const { freeWorktree, throughLocks } = await import(
    "../registry/git-locks.js"
  );
  await freeWorktree(dir, locks);
  return (args, input) =>
    throughLocks({ dir, own: true }, locks, () => git(args, input));
}

/** A checkout that never overwrites a file git does not track. */
const checkout = (git: Git, what: string[]) =>
  git(["checkout", "--quiet", "--no-overwrite-ignore", ...what]);

/** The move from its first step, once the worktree is clean, on the branch, at `from`. */
async function begin(git: Git, dir: string, at: Move): Promise<Advance> {
  const status = await git(["status", "--porcelain", "--untracked-files=no"]);
  if (status.code !== 0 || status.stdout.trim() !== "") return {};
  if (at.signal?.aborted) return {};
  const files = await checkout(git, ["--detach", at.to]);
  if (files.code !== 0) {
    const blocked = await inTheWay(git, dir, at);
    return blocked.length > 0
      ? { blocked }
      : {
          failed: `git could not put the merge in the worktree (git exited with ${files.code ?? "no code"})`,
        };
  }
  // Cancelled while the files moved: back to the branch, which is still at `from`. A restart
  // takes the move up again from the start, or from the detached state if this checkout fails.
  if (at.signal?.aborted) {
    await checkout(git, [at.branch]);
    return {};
  }
  return finish(git, at);
}

/** The branch to the merge while it is still at `from`, then HEAD attached to it. */
async function finish(git: Git, at: Move): Promise<Advance> {
  const moved = await git(["update-ref", at.ref, at.to, at.from]);
  if (moved.code !== 0) {
    // The branch moved meanwhile: the worktree goes back to it as it now is, and the candidate
    // check refuses what it finds there.
    await checkout(git, [at.branch]);
    return {
      failed: "the task's branch moved while the runtime moved it to the merge",
    };
  }
  return attach(git, at);
}

/** HEAD attached to the task's branch again, which is at the merge now. */
async function attach(git: Git, at: Move): Promise<Advance> {
  const attached = await git(["symbolic-ref", "HEAD", at.ref]);
  return attached.code === 0
    ? {}
    : {
        failed: `git could not attach HEAD to the task's branch again (git exited with ${attached.code ?? "no code"})`,
      };
}

/** The paths `to` adds over `from` that are on disk already: files git does not track there. */
async function inTheWay(
  git: Git,
  dir: string,
  at: { from: string; to: string },
): Promise<string[]> {
  const added = await git([
    "diff",
    "--name-only",
    "--no-renames",
    "-z",
    "--diff-filter=A",
    at.from,
    at.to,
  ]);
  if (added.code !== 0) return [];
  return added.stdout
    .split("\0")
    .filter((p) => p !== "" && onDisk(join(dir, p)));
}

function onDisk(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}
