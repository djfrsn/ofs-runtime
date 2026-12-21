/**
 * Reading and removing the git worktrees of a task: what `ofs show` and the control room report,
 * and what `ofs clean` removes. Making them is `worktrees.ts`.
 *
 * A reader that has the task's log passes the repositories of its `workspace.prepared`, and then
 * the **log** says which repositories the task has and what each one's folder, branch and base
 * are (decision 235). The workspace manifest is a file in the task folder, which an agent can
 * write, so it is asked for nothing but the checkout a worktree belongs to; a task whose log holds
 * no workspace yet (one of an older version) is read from the manifest alone, as before.
 */
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { PreparedRepo } from "../exec/event-payloads.js";
import { git, gitSync } from "./git.js";
import { readManifest } from "./manifest.js";

/**
 * One worktree of a task, with the branch's current head. Every field but the checkout comes from
 * the task's log when the caller read it (decision D-key-3): the manifest is a file an agent can
 * write, so a reader that has the log reports what the log says.
 */
export interface TaskWorktree {
  repository: string;
  /** Absolute path of the worktree (it may have been removed by `ofs clean`). */
  path: string;
  /** True while the worktree folder exists. */
  present: boolean;
  branch: string;
  /** The user's checkout the branch lives in, when known. */
  checkout?: string;
  baseCommit: string;
  /** Tip of the task branch, when it can be read. */
  headCommit?: string;
}

/** One worktree of a task as a reader needs it, before its head commit is read. */
type WorktreeFact = Pick<
  TaskWorktree,
  "repository" | "branch" | "baseCommit"
> & { dir: string; checkout?: string | undefined };

/**
 * What a task's worktrees are: the repositories of its `workspace.prepared` when the caller read
 * them, else the manifest's. With the log, an entry of a repository the log does not name is left
 * out, and a repository the manifest has lost is still reported.
 */
function worktreeFacts(
  taskDir: string,
  logged: readonly PreparedRepo[],
): WorktreeFact[] {
  const manifest = readManifest(taskDir).repos;
  if (logged.length === 0)
    return manifest.map((e) => ({
      repository: e.repo,
      dir: e.dir,
      branch: e.branch,
      baseCommit: e.baseCommit,
      checkout: e.checkout,
    }));
  return logged.map((r) => {
    const entry = manifest.find((e) => e.repo === r.repository);
    const fact: WorktreeFact = {
      repository: r.repository,
      dir: r.dir,
      branch: r.branch,
      baseCommit: r.baseCommit,
    };
    // The folder the manifest gives is used only to find the checkout; `prepareWorkspace` refuses
    // a workspace whose folders disagree with the log, so the two agree wherever a task runs.
    if (entry?.checkout !== undefined) fact.checkout = entry.checkout;
    return fact;
  });
}

/**
 * The worktrees recorded for a task (empty for a plain folder or a task never run). `logged` are
 * the repositories of the task's `workspace.prepared`, when the caller read them: the task's
 * repositories, folders, branches and bases are then the log's and not the manifest file's.
 */
export function taskWorktrees(
  taskDir: string,
  logged: readonly PreparedRepo[] = [],
): TaskWorktree[] {
  return worktreeFacts(taskDir, logged).map((e) => {
    const path = join(taskDir, e.dir);
    const present = existsSync(path);
    let checkout = e.checkout;
    if (checkout === undefined && present) {
      const common = gitSync(path, [
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      ]);
      if (common !== undefined && basename(common) === ".git")
        checkout = dirname(common);
    }
    const out: TaskWorktree = {
      repository: e.repository,
      path,
      present,
      branch: e.branch,
      baseCommit: e.baseCommit,
    };
    if (checkout !== undefined) out.checkout = checkout;
    const head = gitSync(checkout ?? path, [
      "rev-parse",
      "--verify",
      "--quiet",
      `refs/heads/${e.branch}`,
    ]);
    if (head !== undefined) out.headCommit = head;
    return out;
  });
}

/** What happened to one worktree in `removeTaskWorktrees`. */
export interface RemovedWorktree {
  repository: string;
  path: string;
  branch: string;
  /** removed; absent (already gone); kept (uncommitted changes, without `force`); failed (git refused). */
  result: "removed" | "absent" | "kept" | "failed";
  reason?: string;
}

/**
 * Removes a task's worktrees through `git worktree remove`, keeping the task branches, the
 * manifest and everything else of the task. A worktree with uncommitted changes is kept unless
 * `force`.
 */
export async function removeTaskWorktrees(
  taskDir: string,
  options: { force?: boolean; logged?: readonly PreparedRepo[] } = {},
): Promise<RemovedWorktree[]> {
  const out: RemovedWorktree[] = [];
  // The branch each line reports is the one the task's log records (`options.logged`), so
  // cleaning names the same branch as the delivery and `ofs show` (decision D-key-3).
  for (const wt of taskWorktrees(taskDir, options.logged ?? [])) {
    const base = {
      repository: wt.repository,
      path: wt.path,
      branch: wt.branch,
    };
    if (!wt.present) {
      out.push({ ...base, result: "absent" });
      continue;
    }
    if (!options.force) {
      const status = await git(wt.path, ["status", "--porcelain"]);
      if (status.code === 0 && status.stdout.trim() !== "") {
        out.push({
          ...base,
          result: "kept",
          reason:
            "it has uncommitted changes (use --force to remove it anyway)",
        });
        continue;
      }
    }
    const where = wt.checkout ?? wt.path;
    const removed = await git(where, [
      "worktree",
      "remove",
      ...(options.force ? ["--force"] : []),
      wt.path,
    ]);
    if (removed.code === 0) out.push({ ...base, result: "removed" });
    else
      out.push({
        ...base,
        result: "failed",
        reason:
          removed.stderr.trim().split("\n").slice(-1)[0] ??
          `git exit ${removed.code}`,
      });
  }
  return out;
}
