/**
 * Reading and removing the git worktrees of a task: what `ofs show` and the control room report,
 * and what `ofs clean` removes. Making them is `worktrees.ts`.
 *
 * A reader passes what the task's own log says (`loggedWorktrees`), and then the **log** says
 * which repositories the task has and what each one's folder, branch and base are (decision 235).
 * The workspace manifest is a file in the task folder, which an agent can write: the checkout it
 * records for a worktree that is there is **verified** against that worktree before any command
 * acts in it, and the manifest is believed unchecked about nothing but a worktree that is gone. A task whose log holds no workspace yet
 * (one of an older version, or one whose preparation was cut short) is read from the manifest,
 * on the branch a run of it would use — the name its creation recorded, or `ofs/<task id>`.
 */
import { existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { PreparedRepo } from "../exec/event-payloads.js";
import type { Store } from "../exec/store.js";
import { taskBranchName, taskCreatedBranch } from "../exec/task-branch.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { git, gitSync, realPath } from "./git.js";
import { readRef, repositoryAt } from "./git-files.js";
import { readManifest } from "./manifest.js";

/**
 * One worktree of a task, with the branch's current head. Every field but the checkout comes from
 * the task's log when the caller read it (decision 404): the manifest is a file an agent can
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

/** What a task's own log says about its worktrees, for the readers below. */
export interface TaskWorktreeSource {
  /**
   * The repositories of the task's `workspace.prepared`, when the caller read that event. Absent
   * — not empty — when the log holds no such event: an empty list says the task has no worktree.
   */
  logged?: readonly PreparedRepo[];
  /**
   * The branch the runtime would put the task's worktrees on, for a task whose workspace the log
   * does not record yet (its preparation was cut short): the name its `task.created` records, or
   * `ofs/<task id>` for a task created before that name was recorded — which is the name a run
   * would use. Either is better than the manifest's, which an agent can write (decision 404).
   */
  branch?: string;
}

/**
 * What the task's own log says about its worktrees, in one read of the two event types that say
 * it: the repositories its workspace was prepared with, and the branch a run would put them on.
 * Every reader of a task's worktrees (`ofs show`, the control room, `ofs clean`) passes this.
 */
export function loggedWorktrees(
  store: Store,
  taskId: string,
): TaskWorktreeSource {
  const events = store.eventsOf(taskId, ["task.created", "workspace.prepared"]);
  // The name its creation recorded, else the one every task had before that was recorded: the
  // same name `prepareWorkspace` would use, so no reader shows a branch a run would not make.
  const out: TaskWorktreeSource = {
    branch: taskCreatedBranch(events) ?? taskBranchName(taskId),
  };
  const record = workspaceRecord(events);
  if (record !== undefined) out.logged = record.repos;
  return out;
}

/**
 * What a task's worktrees are: the repositories its `workspace.prepared` records when the caller
 * read that event, else the manifest's. A task whose log records **no worktree at all**
 * (`repos: []`, a plain folder) therefore has none, however many the manifest claims — a record
 * that is there and empty says as much as one with entries (decision 235).
 *
 * With the log, an entry of a repository the log does not name is left out, a repository the
 * manifest has lost is still reported, and the manifest decides nothing but the folder of a
 * worktree it alone knows. Without it, the branch a run would use wins over the manifest's.
 */
function worktreeFacts(
  taskDir: string,
  source: TaskWorktreeSource,
): WorktreeFact[] {
  const manifest = readManifest(taskDir).repos;
  if (source.logged === undefined)
    return manifest.map((e) => ({
      repository: e.repo,
      dir: e.dir,
      branch: source.branch ?? e.branch,
      baseCommit: e.baseCommit,
      checkout: e.checkout,
    }));
  return source.logged.map((r) => {
    const fact: WorktreeFact = {
      repository: r.repository,
      dir: r.dir,
      branch: r.branch,
      baseCommit: r.baseCommit,
    };
    // Only the manifest knows which checkout a worktree belongs to, and only its entry of this
    // very worktree may say so — for a worktree that is there the path is verified against it
    // below, and for one that is gone it is all that is left to report.
    const entry = manifest.find(
      (e) => e.repo === r.repository && e.dir === r.dir,
    );
    if (entry?.checkout !== undefined) fact.checkout = entry.checkout;
    return fact;
  });
}

/** The common git directory of a folder, or undefined when it is no git work tree. */
function commonDirOf(dir: string): string | undefined {
  const known = repositoryAt(dir);
  if (known !== undefined)
    return known === "none" ? undefined : realPath(known.commonDir);
  const common = gitSync(dir, [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  return common === undefined ? undefined : realPath(common);
}

/**
 * The user's checkout a present worktree belongs to: the path recorded for it, **verified**
 * against the worktree itself — the two must share one common git directory. The manifest is a
 * file an agent can write, and a wrong path there would send `ofs show`'s head lookup and
 * `ofs clean`'s removal to another repository; a path that does not verify is dropped, and those
 * commands then work in the worktree itself.
 *
 * With nothing recorded (a manifest of an older version) the checkout is the folder of the common
 * git directory, when that directory is a `.git` of its own. A checkout whose metadata lives
 * elsewhere (`git init --separate-git-dir`) cannot be found that way — git itself reports the
 * metadata folder as the main work tree — so there the recorded path is the only one there is.
 */
function checkoutOf(
  path: string,
  recorded: string | undefined,
): string | undefined {
  const common = commonDirOf(path);
  if (common === undefined) return undefined;
  if (recorded !== undefined)
    return commonDirOf(recorded) === common ? recorded : undefined;
  return basename(common) === ".git" ? dirname(common) : undefined;
}

/**
 * The worktrees recorded for a task (empty for a plain folder or a task never run). `source` is
 * what the task's own log says: with its `workspace.prepared` the task's repositories, folders,
 * branches and bases are the log's and not the manifest file's.
 */
export function taskWorktrees(
  taskDir: string,
  source: TaskWorktreeSource = {},
): TaskWorktree[] {
  return recordedWorktrees(taskDir, source).map((out) => {
    const where = out.checkout ?? out.path;
    const ref = `refs/heads/${out.branch}`;
    const known = readRef(where, ref);
    const head =
      known === undefined
        ? gitSync(where, ["rev-parse", "--verify", "--quiet", ref])
        : known.id;
    if (head !== undefined) out.headCommit = head;
    return out;
  });
}

/**
 * The worktrees of a task and where each is, with the checkout verified or inferred, and without
 * the head of its branch: what `ofs clean` needs, which reads no branch head.
 */
function recordedWorktrees(
  taskDir: string,
  source: TaskWorktreeSource,
): TaskWorktree[] {
  return worktreeFacts(taskDir, source).map((e) => {
    const path = join(taskDir, e.dir);
    const present = existsSync(path);
    // A worktree that is there is asked whether the recorded checkout is really its own; one that
    // is gone leaves only what its manifest entry recorded, which no command of the runtime acts
    // in (`ofs clean` reports it as absent and removes nothing).
    const checkout = present ? checkoutOf(path, e.checkout) : e.checkout;
    const out: TaskWorktree = {
      repository: e.repository,
      path,
      present,
      branch: e.branch,
      baseCommit: e.baseCommit,
    };
    if (checkout !== undefined) out.checkout = checkout;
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
  options: TaskWorktreeSource & { force?: boolean } = {},
): Promise<RemovedWorktree[]> {
  const out: RemovedWorktree[] = [];
  // The worktrees and the branch of each are the ones the task's log records, so cleaning acts on
  // the same worktrees the delivery and `ofs show` name (decision 404). The head of a branch
  // is not read: removing a worktree does not need it.
  for (const wt of recordedWorktrees(taskDir, options)) {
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
