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
 * event naming it is in the log, by a fast-forward (`advanceToMerge`) that runs only when the
 * worktree is clean, on the task's branch, at the merge's first parent.
 *
 * A fetch that fails is no failure of the delivery: the event says the sync did not happen. Where
 * the branch, the remote and the target come from is the delivery's own rule (`deliveryTarget`,
 * `syncBranch`): the task's log, never a file an agent can write. `git` runs with the delivery's
 * environment, hooks off and no prompt; no URL of a remote and no output of git is recorded.
 */
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import type { OfsEvent } from "../exec/events.js";
import { taskWorkspacePath, type FactoryPaths } from "../exec/home.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { Identities } from "../identity/tokens.js";
import { hasIdentity } from "../registry/git.js";
import { FALLBACK_IDENTITY } from "../registry/worktrees.js";
import { gitEnvironment } from "./identity.js";
import { programPath, TOOL_ENV, type ProgramResult } from "./programs.js";
import type { DeliverSpec } from "./settings.js";
import { syncBranch } from "./sync-base.js";
import { SYNC_FILES_MAX, type DeliverSyncedPayload } from "./sync-types.js";
import { deliveryTarget, stopped, toolRunner, type RunTool } from "./target.js";

/** Never run the user's hooks, never sign. */
const QUIET = ["-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false"];

const SHA = /^[0-9a-f]{40,64}$/;

/** What every use of `git` here needs from the executor. */
interface GitAsk {
  paths: FactoryPaths;
  taskId: string;
  spec: DeliverSpec;
  /** Every event of the task: the workspace record, the parent of a stacked task. */
  events: readonly OfsEvent[];
  commands?: CommandEnvRule | undefined;
  identities?: Identities | undefined;
}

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
   * The branch to sync with, when the delivery names it: the last look is taken on each base the
   * delivery publishes against. Absent: the branch the pull request will go against (`syncBranch`).
   */
  base?: string | undefined;
  /** The run's cancel: after the fetch, a cancelled run merges nothing. */
  signal?: AbortSignal | undefined;
}

/** A sync's event, and every file of a conflict for the repair (the event holds at most 50). */
export interface SyncResult {
  payload: DeliverSyncedPayload;
  conflicts: string[];
}

/** `git` in the task's worktree. */
type Git = (args: readonly string[]) => Promise<ProgramResult>;

/** The payload without its timing, which `syncTarget` adds, and the full conflict list. */
type Found = Omit<DeliverSyncedPayload, "durationMs" | "visit" | "attempt"> & {
  all?: string[];
};

/** The tools of one sync: the environment, `git`'s path and its runner. */
function tools(ask: GitAsk):
  | {
      env: NodeJS.ProcessEnv;
      gitPath: string;
      run: RunTool;
    }
  | undefined {
  const env = buildCommandEnv(ask.commands, TOOL_ENV);
  const gitPath = programPath("git", env);
  if (gitPath === undefined) return undefined;
  const run = toolRunner(
    gitEnvironment({ env, as: ask.spec.as, identities: ask.identities }),
  );
  return { env, gitPath, run };
}

function gitIn(gitPath: string, run: RunTool, dir: string): Git {
  return (args) => run(gitPath, ["-C", dir, ...args], dir);
}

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
  // git's own words are not kept: an error of a fetch can quote the remote's address, and an
  // address can carry a credential (docs/delivery.md).
  if (fetched.code !== 0)
    return {
      reason: `the fetch of ${base} from the remote ${remote} failed (git exited with ${fetched.code ?? "no code"}); run git fetch ${remote} ${base} in the task's worktree to see why`,
    };
  const target = await revParse(git, "FETCH_HEAD^{commit}");
  return target === undefined
    ? {
        reason: `the fetch of ${base} from the remote ${remote} returned no commit`,
      }
    : { target };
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
    ...QUIET,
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
  // What each side changed since they parted: a file in both is an overlap git merged.
  const ours = await changed(git, parted, at.head);
  const theirs = new Set(await changed(git, parted, at.target));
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
  return {
    ...found,
    outcome: "merged",
    merged: commit,
    ...listed(
      ours.filter((f) => theirs.has(f)),
      "overlap",
    ),
  };
}

/** The sync up to its outcome; the timing is added by `syncTarget`. */
async function sync(
  ask: SyncAsk,
  tool: { env: NodeJS.ProcessEnv; gitPath: string; run: RunTool },
): Promise<Found> {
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
    git: tool.gitPath,
    run: tool.run,
  });
  if (stopped(found)) return failed(found.problem.reason);
  const { dir, remote } = found;
  const branch =
    ask.base === undefined
      ? await syncBranch({ ...ask, target: found, env: tool.env })
      : { base: ask.base };
  if (stopped(branch)) return failed(branch.problem.reason, { remote });
  const { base } = branch;
  const git = gitIn(tool.gitPath, tool.run, dir);
  const began = Date.now();
  const fetched = await fetchTarget(git, remote, base);
  const at: Partial<Found> = { base, remote, fetchMs: Date.now() - began };
  if ("reason" in fetched) return failed(fetched.reason, at);
  if (ask.signal?.aborted) return failed("the task was cancelled", at);
  const { target } = fetched;
  const holds = await git(["merge-base", "--is-ancestor", target, head]);
  if (holds.code === 0) return { ...at, outcome: "current", head, target };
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
  const { all = [], ...rest } = found;
  const payload: DeliverSyncedPayload = {
    visit: ask.visit,
    attempt: ask.attempt,
    ...rest,
    durationMs: Date.now() - started,
  };
  if (ask.recheck) payload.recheck = true;
  return { payload, conflicts: all };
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

/**
 * Moves the task's branch to a merge the log names (`from` is its first parent), and only when the
 * worktree is on the task's branch, at `from`, with no change to a tracked file. The move is a
 * fast-forward with `--no-overwrite-ignore`, so git itself refuses to overwrite any file it does
 * not track there, ignored ones included, at the moment it writes the worktree. A refusal is
 * returned as `blocked`, with the paths of the merge that are on disk already (possibly none it
 * can name); the caller sends it through `rework`. Anything else is left exactly as it is, and the
 * delivery's candidate check refuses it as it refuses any other change; nothing is reset. A
 * cancelled run moves nothing. Safe to repeat: at `to` already, nothing is done.
 */
export async function advanceToMerge(
  ask: GitAsk & { from: string; to: string; signal?: AbortSignal | undefined },
): Promise<{ blocked?: string[] }> {
  const tool = tools(ask);
  const [repo, ...more] = workspaceRecord(ask.events)?.repos ?? [];
  if (tool === undefined || repo === undefined || more.length > 0) return {};
  const dir = join(taskWorkspacePath(ask.paths, ask.taskId), repo.dir);
  const git = gitIn(tool.gitPath, tool.run, dir);
  if ((await revParse(git, "HEAD")) !== ask.from) return {};
  const ref = `refs/heads/${repo.branch}`;
  const on = await git(["symbolic-ref", "--quiet", "HEAD"]);
  if (on.code !== 0 || on.stdout.trim() !== ref) return {};
  const status = await git(["status", "--porcelain", "--untracked-files=no"]);
  if (status.code !== 0 || status.stdout.trim() !== "") return {};
  if (ask.signal?.aborted) return {};
  const moved = await git([
    ...QUIET,
    "merge",
    "--ff-only",
    "--no-overwrite-ignore",
    "--quiet",
    ask.to,
  ]);
  if (moved.code === 0 || (await revParse(git, "HEAD")) !== ask.from) return {};
  return { blocked: await inTheWay(git, dir, ask) };
}
