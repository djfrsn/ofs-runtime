/**
 * The target sync of a delivering stage (`x-ofs.deliver.sync`, docs/delivery.md): the runtime
 * fetches the branch the pull request targets and, when the reviewed commit does not hold its
 * head, makes a merge commit of the two itself. A merge commit, never a rebase: the commits a
 * review has seen keep their ids. The checks then run on the merge, and the push is pinned to it
 * (decision 387).
 *
 * The merge is made **without the worktree**: `git merge-tree --write-tree` merges the two
 * commits into a tree and `git commit-tree` writes the commit, so nothing of the task's branch,
 * its index or its files changes while the sync runs. A conflict therefore leaves the worktree as
 * the candidate was by construction, a cancel or a crash in the middle leaves at most an object no
 * ref names, and nothing is ever reset or aborted. The branch is moved to the merge only after the
 * event naming it is in the log (`advanceToMerge`), and only when the worktree is clean, on the
 * task's branch, at the merge's first parent.
 *
 * A fetch that fails is no failure of the delivery: the event says the sync did not happen. Where
 * the branch, the remote and the target come from is the delivery's own rule (`deliveryTarget`,
 * `syncBranch`): the task's log and the forge, never a file an agent can write. `git` runs with
 * the delivery's environment, hooks, file-system monitor and the checkout's own merge drivers
 * off (`sync-git.ts`), and no prompt; no URL of a remote and no output of git or gh is
 * recorded.
 */
import type { NewEvent, OfsEvent } from "../exec/events.js";
import { taskWorkspacePath } from "../exec/home.js";
import { taskTarget } from "./state.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { hasIdentity } from "../registry/git.js";
import { FALLBACK_IDENTITY } from "../registry/worktrees.js";
import { telemetry } from "../telemetry/telemetry.js";
import { fetchHeads, remotePush } from "./pushed.js";
import { syncBranch } from "./sync-base.js";
import {
  safeGitIn,
  syncRefused,
  SHA,
  tools,
  type Git,
  type GitAsk,
  type SyncTools,
} from "./sync-git.js";
import { SYNC_FILES_MAX, type DeliverSyncedPayload } from "./sync-types.js";
import type { DeliverCause } from "./types.js";
import { deliveryTarget, stopped, type DeliverProblem } from "./target.js";

/** What one sync needs from the executor. */
export interface SyncAsk extends GitAsk {
  visit: number;
  attempt: number;
  /** The log of another task of this factory: the parent of a task on top of another one. */
  logOf: (taskId: string) => readonly OfsEvent[];
  /** The clean commit the checks run on before the sync: the reviewed commit, or the last merge. */
  head: string;
  /** Set for the last look before the push. */
  recheck?: boolean;
  /**
   * The branch to sync with, when the delivery names it: the last look is taken on the base the
   * pull request will have. Absent: the branch the pull request will go against (`syncBranch`).
   */
  base?: string | undefined;
  /** The run's cancel: after the fetch, a cancelled run merges nothing. */
  signal?: AbortSignal | undefined;
}

/** A sync's event, and every file of a conflict for the repair (the event holds at most 50). */
export interface SyncResult {
  payload: DeliverSyncedPayload;
  conflicts: string[];
  /** A push of somebody else to the task's branch on the remote, when the fetch showed one. */
  noticed: NewEvent[];
}

/** The payload without its timing, which `syncTarget` adds, and the full conflict list. */
type Found = Omit<DeliverSyncedPayload, "durationMs" | "visit" | "attempt"> & {
  all?: string[];
  noticed?: NewEvent[];
};

/** The names of the files that differ between two commits; undefined when git could not say. */
async function changed(
  git: Git,
  from: string,
  to: string,
): Promise<string[] | undefined> {
  const r = await git(["diff", "--name-only", "--no-renames", "-z", from, to]);
  return r.code === 0
    ? r.stdout.split("\0").filter((p) => p !== "")
    : undefined;
}

/** The files both sides changed since they parted, or that git could not list them. */
async function overlapOf(
  git: Git,
  at: { parted: string; head: string; target: string },
): Promise<Partial<Found>> {
  const ours = await changed(git, at.parted, at.head);
  const theirs = await changed(git, at.parted, at.target);
  if (ours === undefined || theirs === undefined)
    return { overlap: [], overlapUnread: true };
  const both = new Set(theirs);
  return listed(
    ours.filter((f) => both.has(f)),
    "overlap",
  );
}

/** A list of file names as the event holds it: at most `SYNC_FILES_MAX`, and the count beyond. */
function listed(
  files: readonly string[],
  key: "overlap" | "conflicts",
): Partial<Found> {
  const out: Partial<Found> = { [key]: files.slice(0, SYNC_FILES_MAX) };
  if (files.length > SYNC_FILES_MAX)
    out[key === "overlap" ? "overlapCount" : "conflictCount"] = files.length;
  return out;
}

/**
 * Fetches the target branch, and with it the task's own `branch` once that was pushed, so that a
 * push of somebody else is seen without another call.
 */
async function fetchTarget(
  git: Git,
  dir: string,
  at: { remote: string; base: string; branch: string | undefined },
): Promise<
  { target: string; branch: string | undefined } | { reason: string }
> {
  const { remote, base } = at;
  const fetched = await telemetry.span(
    "git.fetch",
    { feature: "landing" },
    () => fetchHeads(git, dir, at),
  );
  // The name is quoted, as it may be the forge's.
  if (fetched === "no-branch")
    return {
      reason: `the target branch ${JSON.stringify(base)} is not a branch name git accepts, so it is not fetched`,
    };
  if (fetched === "no-commit")
    return {
      reason: `the fetch of ${base} from the remote ${remote} returned no commit`,
    };
  // git's own words are not kept: an error of a fetch can quote the remote's address, and an
  // address can carry a credential (docs/delivery.md).
  if ("code" in fetched)
    return {
      reason: `the fetch of ${base} from the remote ${remote} failed (git exited with ${fetched.code ?? "no code"}); run git fetch ${remote} ${base} in the task's worktree to see why`,
    };
  return fetched;
}

/** The merge commit of `head` and `target` for `tree`, as the task's commit identity. */
async function commitMerge(
  git: Git,
  dir: string,
  at: {
    tree: string;
    head: string;
    target: string;
    base: string;
    taskId: string;
  },
): Promise<string | undefined> {
  const identity = (await hasIdentity(dir))
    ? []
    : [
        "-c",
        `user.name=${FALLBACK_IDENTITY.name}`,
        "-c",
        `user.email=${FALLBACK_IDENTITY.email}`,
      ];
  const made = await git([
    ...identity,
    "commit-tree",
    at.tree,
    "-p",
    at.head,
    "-p",
    at.target,
    "-m",
    `ofs: merge ${at.base} (${at.target.slice(0, 12)}) (task ${at.taskId})`,
  ]);
  const sha = made.stdout.trim();
  return made.code === 0 && SHA.test(sha) ? sha : undefined;
}

/** The merge of a fetched target that the reviewed commit does not hold yet. */
async function mergeTarget(
  git: Git,
  dir: string,
  at: { base: string; target: string; head: string; taskId: string },
): Promise<Found> {
  const found = { base: at.base, head: at.head, target: at.target };
  const target = `${at.base} (${at.target.slice(0, 12)})`;
  const forked = await git(["merge-base", at.head, at.target]);
  const parted = forked.stdout.trim();
  if (forked.code !== 0 || !SHA.test(parted))
    return {
      ...found,
      outcome: "refused",
      reason: `${target} and the task's branch share no history, so git will not merge them`,
    };
  const merged = await git([
    "merge-tree",
    "--write-tree",
    "--name-only",
    "-z",
    "--no-messages",
    at.head,
    at.target,
  ]);
  const [tree = "", ...names] = merged.stdout.split("\0");
  if (merged.code === 1 && SHA.test(tree)) {
    const all = [...new Set(names.filter((p) => p !== ""))];
    return { ...found, outcome: "conflict", all, ...listed(all, "conflicts") };
  }
  // The target is known and the branch does not hold it: a merge that cannot be made stops
  // the delivery rather than let it publish a commit known to lack its target.
  if (merged.code !== 0 || !SHA.test(tree))
    return {
      ...found,
      outcome: "blocked",
      reason: `git could not merge ${target} without a worktree (git exited with ${merged.code ?? "no code"}; the sync needs git 2.38 or later)`,
    };
  const commit = await commitMerge(git, dir, { ...at, tree });
  if (commit === undefined)
    return {
      ...found,
      outcome: "blocked",
      reason: `git could not write the merge commit of ${target}`,
    };
  // What each side changed since they parted: a file in both is an overlap git merged.
  const overlap = await overlapOf(git, { ...at, parted });
  const held: Partial<Found> = parted === at.head ? { held: true } : {};
  return { ...found, outcome: "merged", merged: commit, ...held, ...overlap };
}

/**
 * Why a step the sync shares with the delivery did not give an answer, in the runtime's words: the
 * delivery's own message can quote the output of git or gh, which the event never keeps. The
 * delivery itself says the whole of it when it runs into the same problem.
 */
function unread(what: string, problem: DeliverProblem): string {
  if (OWN_WORDS.has(problem.cause)) return problem.reason;
  return `${what} could not be read (${problem.cause}); the delivery says why when it meets the same problem`;
}

/** The causes whose reasons the runtime writes whole, quoting no output of git or gh. */
const OWN_WORDS: ReadonlySet<DeliverCause> = new Set<DeliverCause>([
  "no-worktree",
  "no-base",
  "git-missing",
  "gh-missing",
  "unknown-identity",
]);

/** The sync up to its outcome; the timing is added by `syncTarget`. */
async function sync(ask: SyncAsk, tool: SyncTools): Promise<Found> {
  const { head } = ask;
  const failed = (reason: string, more: Partial<Found> = {}): Found => ({
    ...more,
    outcome: "failed",
    head,
    reason,
  });
  const found = await deliveryTarget({
    record: workspaceRecord(ask.events),
    taskDir: taskWorkspacePath(ask.paths, ask.taskId),
    spec: ask.spec,
    own: taskTarget(ask.events),
    git: tool.gitPath,
    run: tool.run,
  });
  if (stopped(found)) return failed(unread("the task's remote", found.problem));
  const { dir, remote } = found;
  const branch =
    ask.base === undefined
      ? await syncBranch({ ...ask, target: found, env: tool.env })
      : { base: ask.base };
  if (stopped(branch))
    return failed(unread("the pull request's target", branch.problem), {
      remote,
    });
  const { base } = branch;
  const safe = await safeGitIn(tool, dir);
  // Not a failed fetch: a cause an agent can make never lets the delivery go on unlooked-at.
  if ("refused" in safe)
    return {
      outcome: "blocked",
      head,
      base,
      remote,
      reason: syncRefused(safe.refused),
    };
  const { git } = safe;
  const began = Date.now();
  const published = ask.events.some((e) => e.type === "deliver.pushed");
  const branchThere = published ? found.branch : undefined;
  const heads = { remote, base, branch: branchThere };
  const fetched = await fetchTarget(git, dir, heads);
  const at: Partial<Found> = { base, remote, fetchMs: Date.now() - began };
  if ("reason" in fetched) return failed(fetched.reason, at);
  if (ask.signal?.aborted) return failed("the task was cancelled", at);
  const { target, branch: tip } = fetched;
  at.noticed = await remotePush(git, { dir, tip, target, events: ask.events });
  const holds = await git(["merge-base", "--is-ancestor", target, head]);
  if (holds.code === 0) {
    // Each holds the other only when they are one commit.
    if (target === head) at.held = true;
    return { ...at, outcome: "current", head, target };
  }
  const merged = await mergeTarget(git, dir, {
    base,
    target,
    head,
    taskId: ask.taskId,
  });
  return { ...at, ...merged };
}

/**
 * Brings the reviewed commit up to date with its pull request's target, and says what came of it.
 * Changes no ref and no file: the branch is moved by `advanceToMerge`, once the event is in the
 * log. Never throws for a problem of git or of the network: every one is an outcome of its own.
 */
export async function syncTarget(ask: SyncAsk): Promise<SyncResult> {
  const started = Date.now();
  const tool = tools(ask);
  const found: Found =
    tool === undefined
      ? {
          outcome: "failed",
          head: ask.head,
          reason: "git is not on the PATH of the commands the runtime runs",
        }
      : await sync(ask, tool);
  const { all = [], noticed = [], ...rest } = found;
  const payload: DeliverSyncedPayload = {
    visit: ask.visit,
    attempt: ask.attempt,
    ...rest,
    durationMs: Date.now() - started,
  };
  if (ask.recheck) payload.recheck = true;
  return { payload, conflicts: all, noticed };
}
