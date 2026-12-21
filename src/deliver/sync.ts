/**
 * The target sync of a delivering stage (`x-ofs.deliver.sync`, docs/delivery.md): before the
 * stage's checks run, the runtime fetches the branch the pull request targets and, when the task's
 * branch does not hold its head, merges it into the task's branch itself. A merge commit, never a
 * rebase: the commits a review has seen keep their ids. The checks then run on the merge, and the
 * push is pinned to it (decision 387).
 *
 * A conflict is no failure of the task: the merge is abandoned, the worktree is left as the
 * candidate was, and the caller sends the work back through `rework`. A fetch that fails is no
 * failure of the delivery either: the event says the sync did not happen and why.
 *
 * Where the branch, the remote and the target come from is the delivery's own rule
 * (`deliveryTarget`): the task's log, never a file an agent can write. `git` runs with the
 * delivery's environment, hooks off and no prompt; no URL of a remote is ever recorded.
 */
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import type { WorkspacePreparedPayload } from "../exec/events.js";
import { taskWorkspacePath, type FactoryPaths } from "../exec/home.js";
import type { Identities } from "../identity/tokens.js";
import { hasIdentity } from "../registry/git.js";
import { FALLBACK_IDENTITY } from "../registry/worktrees.js";
import { TOOL_ENV } from "./deliver.js";
import { gitEnvironment } from "./identity.js";
import { programPath, tail, type ProgramResult } from "./programs.js";
import type { DeliverSpec } from "./settings.js";
import { SYNC_FILES_MAX, type DeliverSyncedPayload } from "./sync-types.js";
import { deliveryTarget, stopped, toolRunner } from "./target.js";

/** Never run the user's hooks, never sign, never reuse a recorded resolution. */
const QUIET = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "commit.gpgsign=false",
  "-c",
  "rerere.enabled=false",
];

const SHA = /^[0-9a-f]{40,64}$/;

/** What one sync needs from the executor. */
export interface SyncAsk {
  paths: FactoryPaths;
  taskId: string;
  visit: number;
  attempt: number;
  spec: DeliverSpec;
  /** The task's `workspace.prepared`: its worktree and branch, from the log. */
  record: WorkspacePreparedPayload | undefined;
  /** The task was started on top of another task (`task.created.onto`). */
  stacked: boolean;
  /** The commit the stage's checks expect before the sync: the commit the review saw. */
  head: string;
  commands?: CommandEnvRule | undefined;
  identities?: Identities | undefined;
}

/** `git` in the task's worktree. */
type Git = (args: readonly string[]) => Promise<ProgramResult>;

/** The payload without its timing, which `syncTarget` adds. */
type Found = Omit<DeliverSyncedPayload, "durationMs" | "visit" | "attempt">;

async function revParse(git: Git, rev: string): Promise<string | undefined> {
  const r = await git(["rev-parse", "--verify", "--quiet", rev]);
  const sha = r.stdout.trim();
  return r.code === 0 && SHA.test(sha) ? sha : undefined;
}

/** The names of the files that differ between two commits. */
async function changed(git: Git, from: string, to: string): Promise<string[]> {
  const r = await git(["diff", "--name-only", "--no-renames", "-z", from, to]);
  return r.code === 0 ? r.stdout.split("\0").filter((p) => p !== "") : [];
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
 * Sets aside what an earlier process left of a sync it did not record: a merge it was in the
 * middle of, or a merge commit on top of the commit the checks expect. Only a two-parent commit
 * whose first parent is that commit, on a clean worktree, is taken back; anything else is left as
 * it is and the checks refuse it as they refuse any other change. True when something was undone.
 */
async function setAsideUnrecorded(git: Git, head: string): Promise<boolean> {
  if ((await revParse(git, "MERGE_HEAD")) !== undefined) {
    await git(["merge", "--abort"]);
    return true;
  }
  const now = await revParse(git, "HEAD");
  if (now === undefined || now === head) return false;
  const first = await revParse(git, "HEAD^1");
  const second = await revParse(git, "HEAD^2");
  const status = await git(["status", "--porcelain", "--untracked-files=no"]);
  if (first !== head || second === undefined || status.stdout.trim() !== "")
    return false;
  const reset = await git(["reset", "--hard", "--quiet", head]);
  return reset.code === 0;
}

/** Leaves the worktree as the candidate was after a merge that did not finish. */
async function abandon(git: Git, head: string): Promise<void> {
  const aborted = await git(["merge", "--abort"]);
  if (aborted.code !== 0 || (await revParse(git, "HEAD")) !== head)
    await git(["reset", "--hard", "--quiet", head]);
}

/** The merge itself, as the task's commit identity: the checkout's, else the runtime's own. */
async function merge(
  git: Git,
  dir: string,
  at: { base: string; target: string; branch: string; taskId: string },
): Promise<ProgramResult> {
  const identity = (await hasIdentity(dir))
    ? []
    : [
        "-c",
        `user.name=${FALLBACK_IDENTITY.name}`,
        "-c",
        `user.email=${FALLBACK_IDENTITY.email}`,
      ];
  return git([
    ...QUIET,
    ...identity,
    "merge",
    "--no-ff",
    "--no-edit",
    "--no-verify",
    "-m",
    `ofs: merge ${at.base} (${at.target.slice(0, 12)}) into ${at.branch} (task ${at.taskId})`,
    at.target,
  ]);
}

/** Fetches the target branch; its head is read from this worktree's own `FETCH_HEAD`. */
async function fetchTarget(
  git: Git,
  remote: string,
  base: string,
): Promise<{ target: string } | { reason: string }> {
  const fetched = await git([
    ...QUIET,
    "fetch",
    // No remote-tracking branch of the checkout is updated: the worktrees share them, and
    // the sync reads the target from this worktree's own FETCH_HEAD alone.
    "--refmap=",
    "--no-tags",
    "--no-recurse-submodules",
    "--quiet",
    remote,
    `refs/heads/${base}`,
  ]);
  if (fetched.code !== 0)
    return {
      reason: `the fetch of ${base} from ${remote} failed (${tail(fetched.stderr) || `exit ${fetched.code ?? "none"}`})`,
    };
  const target = await revParse(git, "FETCH_HEAD^{commit}");
  return target === undefined
    ? { reason: `the fetch of ${base} from ${remote} returned no commit` }
    : { target };
}

/** The merge of a fetched target that the branch does not hold yet. */
async function mergeTarget(
  git: Git,
  dir: string,
  at: {
    base: string;
    target: string;
    branch: string;
    head: string;
    taskId: string;
  },
): Promise<Found> {
  const forked = (await git(["merge-base", at.head, at.target])).stdout.trim();
  const parted = SHA.test(forked) ? forked : undefined;
  // What each side changed since they parted: a file in both is an overlap git merged.
  const ours = parted === undefined ? [] : await changed(git, parted, at.head);
  const theirs = new Set(
    parted === undefined ? [] : await changed(git, parted, at.target),
  );
  const result = await merge(git, dir, at);
  const found = { base: at.base, head: at.head, target: at.target };
  if (result.code === 0) {
    const merged = await revParse(git, "HEAD");
    if (merged !== undefined && merged !== at.head)
      return {
        ...found,
        outcome: "merged",
        merged,
        ...listed(
          ours.filter((f) => theirs.has(f)),
          "overlap",
        ),
      };
  }
  const unmerged = await git(["diff", "--name-only", "--diff-filter=U", "-z"]);
  const conflicts = unmerged.stdout.split("\0").filter((p) => p !== "");
  await abandon(git, at.head);
  if (conflicts.length > 0)
    return { ...found, outcome: "conflict", ...listed(conflicts, "conflicts") };
  return {
    ...found,
    outcome: "failed",
    reason: `git did not merge ${at.base} (${at.target.slice(0, 12)}): ${tail(`${result.stdout}\n${result.stderr}`) || "no output"}`,
  };
}

/** The sync up to its outcome; `again` and the timing are added by `syncTarget`. */
async function sync(
  ask: SyncAsk,
  git: (dir: string) => Git,
  gitPath: string,
  run: Parameters<typeof deliveryTarget>[0]["run"],
): Promise<Found> {
  const { head } = ask;
  const failed = (reason: string, more: Partial<Found> = {}): Found => ({
    ...more,
    outcome: "failed",
    head,
    reason,
  });
  if (ask.stacked && ask.spec.base === undefined)
    return {
      outcome: "skipped",
      head,
      reason:
        "the task is on top of another task, and its pull request targets that task's branch while it is open; a stack is not synced",
    };
  const found = await deliveryTarget({
    record: ask.record,
    taskDir: taskWorkspacePath(ask.paths, ask.taskId),
    spec: ask.spec,
    git: gitPath,
    run,
  });
  if (stopped(found)) return failed(found.problem.reason);
  const { dir, remote, base, branch } = found;
  const inDir = git(dir);
  const undone = await setAsideUnrecorded(inDir, head);
  const began = Date.now();
  const fetched = await fetchTarget(inDir, remote, base);
  const at: Partial<Found> = { base, remote, fetchMs: Date.now() - began };
  if (undone) at.again = true;
  if ("reason" in fetched) return failed(fetched.reason, at);
  const { target } = fetched;
  const holds = await inDir(["merge-base", "--is-ancestor", target, head]);
  if (holds.code === 0) return { ...at, outcome: "current", head, target };
  const merged = await mergeTarget(inDir, dir, {
    base,
    target,
    branch,
    head,
    taskId: ask.taskId,
  });
  return { ...at, ...merged };
}

/**
 * Brings the task's branch up to date with its pull request's target, and says what came of it.
 * Never throws for a problem of git or of the network: every one is an outcome of its own.
 */
export async function syncTarget(ask: SyncAsk): Promise<DeliverSyncedPayload> {
  const started = Date.now();
  const env = buildCommandEnv(ask.commands, TOOL_ENV);
  const gitPath = programPath("git", env);
  const run = toolRunner(
    gitEnvironment({ env, as: ask.spec.as, identities: ask.identities }),
  );
  const done = (found: Found): DeliverSyncedPayload => ({
    visit: ask.visit,
    attempt: ask.attempt,
    ...found,
    durationMs: Date.now() - started,
  });
  if (gitPath === undefined)
    return done({
      outcome: "failed",
      head: ask.head,
      reason: "git is not on the PATH of the commands the runtime runs",
    });
  const git =
    (dir: string): Git =>
    (args) =>
      run(gitPath, ["-C", dir, ...args], dir);
  return done(await sync(ask, git, gitPath, run));
}
