/**
 * The branch of a task's new round after a landing (docs/execution.md, "Rounds"): where it starts,
 * and how the worktree of the round before is put on it. What is done here can be done again after a
 * stop at any point.
 */
import type { LockAsk } from "./git-lock-types.js";
import { throughLocks } from "./git-locks.js";
import { git, type GitResult, NO_HOOKS, refId, UNTRANSLATED } from "./git.js";
import { WorkspaceError } from "./manifest.js";

/** The worktree of one repository, and the branch the round is to work on. */
interface RoundWorktree {
  checkout: string;
  path: string;
  branch: string;
  /** `owner/name` of the repository. */
  label: string;
  locks: LockAsk | undefined;
}

/**
 * The commit the round's branch starts at: `newest`, that of the branch the task lands on. A branch
 * of that name is there when a process stopped after it made it: its commit is then the start, so
 * long as the target holds it, which a branch somebody made with work of its own does not.
 */
export async function roundBase(
  { checkout, branch, label }: Omit<RoundWorktree, "path" | "locks">,
  newest: string,
): Promise<string> {
  const tip = await refId(checkout, `refs/heads/${branch}`);
  if (tip === undefined) return newest;
  const held = ["merge-base", "--is-ancestor", tip, newest];
  if ((await git(checkout, held)).code === 0) return tip;
  throw new WorkspaceError(
    `the checkout of ${label} has a branch ${branch} already, with commits that are not on the branch the task lands on: rename it (git branch -m ${branch} <name>), then resume the task`,
  );
}

/**
 * Puts the worktree of the round before on the round's branch. What is not committed there is
 * committed (`commit`) to the branch it is on first.
 */
export async function moveToBranch(
  { checkout, path, branch, label, locks }: RoundWorktree,
  baseCommit: string,
  commit: (path: string, message: string) => Promise<GitResult>,
): Promise<void> {
  const at = { dir: path, own: true };
  const on = await git(path, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (on.code === 0 && on.stdout.trim() === branch) return;
  const subject = `ofs: left in the worktree when the task went on to ${branch}`;
  let done = await throughLocks(at, locks, () => commit(path, subject));
  if (done.code === 0)
    done = await throughLocks(at, locks, async () => {
      const made = await refId(checkout, `refs/heads/${branch}`);
      const to =
        made === undefined
          ? ["--no-track", "-c", branch, baseCommit]
          : [branch];
      const args = [...NO_HOOKS, "switch", "--quiet", ...to];
      return git(path, args, 60_000, UNTRANSLATED);
    });
  if (done.code !== 0)
    throw new WorkspaceError(
      `could not put the worktree of ${label} at ${path} on the new branch ${branch}: ${done.stderr.trim().split("\n").slice(-2).join(" ")}`,
    );
}
