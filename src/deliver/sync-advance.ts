/**
 * The move of the task's branch to a merge the target sync made (`x-ofs.deliver.sync`,
 * docs/delivery.md), once the event naming the merge is in the log. It touches no other branch
 * and no file git does not track, and it never resets anything.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { taskWorkspacePath } from "../exec/home.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import {
  DRIVERS_UNREAD,
  QUIET,
  revParse,
  safeGitIn,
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

/**
 * Moves the task's branch to a merge the log names (`from` is its first parent), and only when the
 * worktree is on the task's branch, at `from`, with no change to a tracked file. Three steps, none
 * of which can touch another branch: the files move by a checkout of the merge with HEAD detached
 * (`--no-overwrite-ignore`, so git itself refuses to overwrite a file it does not track there,
 * ignored ones included); the task's branch moves by `update-ref` only while it is still at `from`;
 * HEAD is then attached to it again. A branch switched to in the meantime is left where it was.
 *
 * A refusal over files in the way is `blocked`, with those files, for `rework`; any other failure
 * (a locked index, a branch that moved meanwhile) is `failed`, with git's exit code and none of
 * its words. Anything else is left exactly as it is, and the delivery's candidate check refuses it
 * as it refuses any other change; nothing is reset. A cancelled run moves nothing. Safe to repeat:
 * at `to` already, nothing is done.
 */
export async function advanceToMerge(
  ask: GitAsk & { from: string; to: string; signal?: AbortSignal | undefined },
): Promise<Advance> {
  const tool = tools(ask);
  const [repo, ...more] = workspaceRecord(ask.events)?.repos ?? [];
  if (tool === undefined || repo === undefined || more.length > 0) return {};
  const dir = join(taskWorkspacePath(ask.paths, ask.taskId), repo.dir);
  const git = await safeGitIn(tool, dir);
  if (git === undefined) return { failed: DRIVERS_UNREAD };
  if ((await revParse(git, "HEAD")) !== ask.from) return {};
  const ref = `refs/heads/${repo.branch}`;
  const on = await git(["symbolic-ref", "--quiet", "HEAD"]);
  if (on.code !== 0 || on.stdout.trim() !== ref) return {};
  const status = await git(["status", "--porcelain", "--untracked-files=no"]);
  if (status.code !== 0 || status.stdout.trim() !== "") return {};
  if (ask.signal?.aborted) return {};
  return moveTo(git, dir, { ...ask, ref, branch: repo.branch });
}

/** A checkout that never overwrites a file git does not track, hooks off. */
const checkout = (git: Git, what: string[]) =>
  git([...QUIET, "checkout", "--quiet", "--no-overwrite-ignore", ...what]);

/** The three steps of `advanceToMerge`, once every condition held. */
async function moveTo(
  git: Git,
  dir: string,
  at: { from: string; to: string; ref: string; branch: string },
): Promise<Advance> {
  const files = await checkout(git, ["--detach", at.to]);
  if (files.code !== 0) {
    const blocked = await inTheWay(git, dir, at);
    return blocked.length > 0
      ? { blocked }
      : {
          failed: `git could not put the merge in the worktree (git exited with ${files.code ?? "no code"})`,
        };
  }
  const moved = await git(["update-ref", at.ref, at.to, at.from]);
  if (moved.code !== 0) {
    // The branch moved meanwhile: the worktree goes back to it as it now is, and the candidate
    // check refuses what it finds there.
    await checkout(git, [at.branch]);
    return {
      failed: "the task's branch moved while the runtime moved it to the merge",
    };
  }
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
