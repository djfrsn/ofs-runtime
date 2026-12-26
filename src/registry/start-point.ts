/**
 * Where a task's branch starts: the tip of the default branch of the checkout, or of the branch
 * the task's log names (`remote-branch.ts`), or, for a task started on top of another task
 * (`ofs run --onto`), the tip of that task's branch (docs/delivery.md). Kept out of
 * `worktrees.ts` so both files stay small.
 */
import type { TaskOnto } from "../deliver/stack-types.js";
import { hasLooseCommit, readRef } from "./git-files.js";
import type { LockAsk } from "./git-lock-types.js";
import { git, gitOk } from "./git.js";
import { WorkspaceError } from "./manifest.js";

/** What a task's log says of where its branch starts; nothing for the default branch. */
export interface StartFrom {
  /** The task this one is on top of. */
  onto?: TaskOnto | undefined;
  /** The branch the task starts from and lands on. */
  targetBranch?: string | undefined;
  /** For the fetch of that branch. */
  locks?: LockAsk | undefined;
}

/** The commit a ref points at, or undefined when the checkout does not have it. */
async function commitOf(
  checkout: string,
  ref: string,
): Promise<string | undefined> {
  const result = await git(checkout, ["rev-parse", "--verify", "--quiet", ref]);
  const sha = result.stdout.trim();
  return result.code === 0 && /^[0-9a-f]{40,64}$/.test(sha) ? sha : undefined;
}

/**
 * The tip of `origin/HEAD`, else of `HEAD`, when git's files say which commit it is and that the
 * checkout has it (`git-files.ts`). Undefined: ask git.
 */
function tipInFiles(checkout: string): string | undefined {
  const remote = readRef(checkout, "refs/remotes/origin/HEAD");
  if (remote === undefined) return undefined;
  const id = remote.id ?? readRef(checkout, "HEAD")?.id;
  return id !== undefined && hasLooseCommit(checkout, id) ? id : undefined;
}

/**
 * The commit a new task branch starts from: the tip of the branch of the task it is started on
 * top of, else the newest commit of the branch its log names, else the tip of `origin/HEAD` and,
 * without one, of `HEAD`. The parent's branch is the one its own log records, so a parent whose
 * branch the checkout no longer has is an error that names it rather than a task silently cut from
 * the default branch.
 */
export async function startPoint(
  checkout: string,
  { onto, targetBranch, locks }: StartFrom = {},
): Promise<string> {
  if (onto !== undefined) {
    const tip = await commitOf(checkout, `refs/heads/${onto.branch}^{commit}`);
    if (tip !== undefined) return tip;
    throw new WorkspaceError(
      `the checkout at ${checkout} has no branch ${onto.branch} of task ${onto.task}, so this task cannot start on top of it`,
    );
  }
  if (targetBranch !== undefined) {
    // Loaded here: a task on the default branch fetches nothing.
    const { branchTip } = await import("./remote-branch.js");
    return branchTip(checkout, targetBranch, locks);
  }
  const read = tipInFiles(checkout);
  if (read !== undefined) return read;
  // rev-parse stops at an unknown revision. Read HEAD first so a missing origin/HEAD
  // leaves the local tip in stdout. When both resolve, the remote tip is last.
  const local = "HEAD^{commit}";
  const remote = "refs/remotes/origin/HEAD^{commit}";
  const tips = await git(checkout, ["rev-parse", "--revs-only", local, remote]);
  const last = tips.stdout.trim().split("\n").at(-1);
  if (tips.code === 0 && last && /^[0-9a-f]{40,64}$/.test(last)) return last;
  // An unborn HEAD can still have a remote default. Verify individually on failure.
  for (const ref of [remote, local]) {
    const tip = await commitOf(checkout, ref);
    if (tip !== undefined) return tip;
  }
  throw new WorkspaceError(
    `the checkout at ${checkout} has no commit to start a task branch from`,
  );
}

/**
 * The base of a task branch whose record is lost: where it left the branch it was cut from (the
 * parent's branch for a task on top of another, else the branch its log names or the default one).
 */
export async function branchBase(
  checkout: string,
  branch: string,
  from: StartFrom,
): Promise<string> {
  const tip = await startPoint(checkout, from);
  const base = await git(checkout, ["merge-base", tip, `refs/heads/${branch}`]);
  if (base.code === 0 && base.stdout.trim() !== "") return base.stdout.trim();
  return (await gitOk(checkout, ["rev-parse", `refs/heads/${branch}`])).trim();
}
