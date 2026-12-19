/**
 * Git worktree workspaces. Each non-deferred repository of the factory gets a worktree of its
 * mapped checkout under the task's workspace folder, on a new branch `ofs/<task>` cut from the
 * checkout's default branch tip (`origin/HEAD`, else `HEAD`). The user's checkout keeps its
 * working tree and current branch: only a worktree and a branch are added to it.
 *
 * One repository: the agent works in that worktree. Several: in the workspace folder, with the
 * worktrees side by side. No repository: a plain folder.
 */
import { existsSync, mkdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { taskWorkspacePath } from "../exec/home.js";
import type {
  CommitRequest,
  PreparedWorkspace,
  WorkspaceCommit,
  WorkspaceProvider,
  WorkspaceRequest,
} from "../exec/workspace.js";
import type { RepoRef } from "../model/types.js";
import { git, gitOk, gitSync, realPath, workTreeRoot } from "./git.js";
import {
  checkManifest,
  readManifest,
  WorkspaceError,
  writeManifest,
  type Manifest,
  type ManifestEntry,
} from "./manifest.js";
import { repoLabel } from "./remote.js";
import type { TreeChange, TreeSnapshot } from "../exec/turn-guard-types.js";
import {
  restoreTrees,
  snapshotTrees,
  treeChanges,
  type GuardedWorktree,
} from "./turn-guard-git.js";

/** Never run the user's hooks when adding a worktree or committing. */
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];

/** Identity of the runtime's commits when the checkout has none configured. */
export const FALLBACK_IDENTITY = {
  name: "ofs-runtime",
  email: "ofs-runtime@localhost",
};

/** Most changed paths listed in a `workspace.committed` event. */
const MAX_PATHS = 50;

/** One worktree of a task, as recorded in its manifest, with the branch's current head. */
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

/** The worktrees recorded for a task (empty for a plain folder or a task never run). */
export function taskWorktrees(taskDir: string): TaskWorktree[] {
  return readManifest(taskDir).repos.map((e) => {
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
      repository: e.repo,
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

/** A folder name made of letters, digits, `.`, `_` and `-` only. */
function clean(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]+/g, "-");
}

/** True when the name at `i` occurs more than once in `list`. */
function dup(list: string[], i: number): boolean {
  return list.filter((n) => n === list[i]).length > 1;
}

/** Folder names: the repository name, or `owner-name` (then `forge-owner-name`) when names collide. */
function folderNames(repos: readonly RepoRef[]): string[] {
  const names = repos.map((r) => clean(r.name));
  const second = names.map((n, i) =>
    dup(names, i) ? clean(`${repos[i]?.owner}-${repos[i]?.name}`) : n,
  );
  return second.map((n, i) =>
    dup(second, i)
      ? clean(
          `${repos[i]?.codeForge ?? "repo"}-${repos[i]?.owner}-${repos[i]?.name}`,
        )
      : n,
  );
}

/** The commit a new task branch starts from: the tip of `origin/HEAD`, else `HEAD`. */
async function defaultTip(checkout: string): Promise<string> {
  for (const ref of ["refs/remotes/origin/HEAD^{commit}", "HEAD^{commit}"]) {
    const result = await git(checkout, [
      "rev-parse",
      "--verify",
      "--quiet",
      ref,
    ]);
    const sha = result.stdout.trim();
    if (result.code === 0 && /^[0-9a-f]{40,64}$/.test(sha)) return sha;
  }
  throw new WorkspaceError(
    `the checkout at ${checkout} has no commit to start a task branch from`,
  );
}

/** The base of a task branch whose record is lost: where it left the default branch tip. */
async function branchBase(checkout: string, branch: string): Promise<string> {
  const tip = await defaultTip(checkout);
  const base = await git(checkout, ["merge-base", tip, `refs/heads/${branch}`]);
  if (base.code === 0 && base.stdout.trim() !== "") return base.stdout.trim();
  return (await gitOk(checkout, ["rev-parse", `refs/heads/${branch}`])).trim();
}

export interface GitWorktreeOptions {
  /** The checkout of a repository on this machine (from the machine config). */
  checkoutFor: (repo: RepoRef) => string | undefined;
}

export class GitWorktreeWorkspaces implements WorkspaceProvider {
  private readonly options: GitWorktreeOptions;
  /**
   * The worktrees `prepare` returned, by task folder. `commit` uses them rather than the
   * manifest, so a rewritten or emptied manifest cannot move the runtime's commit to another
   * folder or skip it (decision 236).
   */
  private readonly prepared = new Map<string, ManifestEntry[]>();

  constructor(options: GitWorktreeOptions) {
    this.options = options;
  }

  async prepare(request: WorkspaceRequest): Promise<PreparedWorkspace> {
    const dir = taskWorkspacePath(request.paths, request.taskId);
    mkdirSync(dir, { recursive: true });
    const repos = request.repositories.filter((r) => !r.deferred);
    if (repos.length === 0) return { cwd: dir, git: false, baseCommit: null };

    // Fail before touching anything when a repository has no checkout.
    const targets = repos.map((repo) => {
      const checkout = this.options.checkoutFor(repo);
      if (checkout === undefined) {
        const key = repoLabel(repo);
        throw new WorkspaceError(
          `repository ${key} has no checkout on this machine. Map it with: ofs checkout ${key} <dir>`,
        );
      }
      if (!existsSync(checkout)) {
        throw new WorkspaceError(
          `the checkout of ${repoLabel(repo)} at ${checkout} does not exist. Map it again with: ofs checkout ${repoLabel(repo)} <dir>`,
        );
      }
      return { repo, checkout };
    });

    const names = folderNames(repos);
    const named = targets.flatMap(({ repo, checkout }, i) => {
      const name = names[i];
      return name === undefined ? [] : [{ repo, checkout, name }];
    });
    // A resumed task: the manifest must agree with the log, and the log's bases are used.
    const logged = request.recorded ?? [];
    const manifest =
      logged.length > 0 ? checkManifest(dir, logged) : readManifest(dir);
    const branch = `ofs/${request.taskId}`;
    const prepared: ManifestEntry[] = [];
    for (const { repo, checkout, name } of named) {
      const label = repoLabel(repo);
      const path = join(dir, name);
      const recorded = manifest.repos.find((e) => e.repo === label);
      prepared.push(
        await this.worktree(
          checkout,
          path,
          branch,
          label,
          recorded,
          dir,
          manifest,
        ),
      );
    }

    this.prepared.set(dir, prepared);
    const preparedRepos = prepared.map((e) => ({
      repository: e.repo,
      dir: e.dir,
      branch: e.branch,
      baseCommit: e.baseCommit,
    }));
    const [only] = prepared;
    if (prepared.length === 1 && only !== undefined) {
      return {
        cwd: realPath(join(dir, only.dir)),
        git: true,
        baseCommit: only.baseCommit,
        repos: preparedRepos,
        branch,
      };
    }
    // The branch is named only when a worktree of the task is on it; without one there is no
    // task branch, and `OFS_TASK_BRANCH` is empty (docs/execution.md).
    const several: PreparedWorkspace = {
      cwd: realPath(dir),
      git: false,
      baseCommit: null,
      repos: preparedRepos,
    };
    if (prepared.length > 0) several.branch = branch;
    return several;
  }

  /**
   * Commits the uncommitted changes of each worktree of the task (`git add -A`, hooks off, no
   * signing prompt), as the checkout's git identity or, when it has none, as `ofs-runtime`.
   * Worktrees without changes get no commit.
   */
  async commit(request: CommitRequest): Promise<WorkspaceCommit[]> {
    const dir = taskWorkspacePath(request.paths, request.taskId);
    const out: WorkspaceCommit[] = [];
    const entries = this.prepared.get(dir) ?? readManifest(dir).repos;
    for (const entry of entries) {
      const path = join(dir, entry.dir);
      if (!existsSync(path)) continue;
      const status = await gitOk(path, [
        "status",
        "--porcelain",
        "--untracked-files=all",
      ]);
      if (status.trim() === "") continue;
      await gitOk(path, ["add", "-A"]);
      const staged = (
        await gitOk(path, ["diff", "--cached", "--name-only", "-z"])
      )
        .split("\0")
        .filter((p) => p !== "");
      if (staged.length === 0) continue;
      const identity: string[] = [];
      const name = (await git(path, ["config", "user.name"])).stdout.trim();
      const email = (await git(path, ["config", "user.email"])).stdout.trim();
      if (name === "" || email === "")
        identity.push(
          "-c",
          `user.name=${FALLBACK_IDENTITY.name}`,
          "-c",
          `user.email=${FALLBACK_IDENTITY.email}`,
        );
      const committed = await git(path, [
        ...NO_HOOKS,
        ...identity,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "--no-verify",
        "-m",
        request.message,
      ]);
      if (committed.code !== 0) {
        throw new WorkspaceError(
          `could not commit the work of task ${request.taskId} in ${entry.repo}: ${committed.stderr.trim().split("\n").slice(-2).join(" ")}`,
        );
      }
      const commit = (await gitOk(path, ["rev-parse", "HEAD"])).trim();
      out.push({
        repository: entry.repo,
        dir: entry.dir,
        commit,
        paths: staged.slice(0, MAX_PATHS),
        pathCount: staged.length,
      });
    }
    return out;
  }

  /** The guard of a turn that may not change files (src/registry/turn-guard-git.ts). */
  snapshot(request: WorkspaceRequest): Promise<TreeSnapshot[]> {
    return snapshotTrees(this.guarded(request));
  }

  changes(
    request: WorkspaceRequest,
    before: readonly TreeSnapshot[],
  ): Promise<TreeChange[]> {
    return treeChanges(this.guarded(request), before);
  }

  restore(
    request: WorkspaceRequest,
    before: readonly TreeSnapshot[],
  ): Promise<void> {
    return restoreTrees(this.guarded(request), before);
  }

  /** The task's worktrees that exist, from what `prepare` returned (as `commit` takes them). */
  private guarded(request: WorkspaceRequest): GuardedWorktree[] {
    const dir = taskWorkspacePath(request.paths, request.taskId);
    const entries = this.prepared.get(dir) ?? readManifest(dir).repos;
    return entries
      .map((e) => ({ repository: e.repo, dir: e.dir, path: join(dir, e.dir) }))
      .filter((w) => existsSync(w.path));
  }

  private async worktree(
    checkout: string,
    path: string,
    branch: string,
    label: string,
    recorded: ManifestEntry | undefined,
    dir: string,
    manifest: Manifest,
  ): Promise<ManifestEntry> {
    const folder = path.slice(dir.length + 1);
    // Reuse: the folder is already the top of a work tree (a resumed task).
    if (existsSync(path) && (await workTreeRoot(path)) === realPath(path)) {
      const baseCommit =
        recorded?.baseCommit ??
        (await gitOk(path, ["rev-parse", "HEAD"])).trim();
      const entry = { repo: label, dir: folder, branch, baseCommit, checkout };
      if (!recorded || recorded.checkout === undefined)
        this.record(dir, manifest, entry);
      return entry;
    }
    if (existsSync(path))
      throw new WorkspaceError(
        `${path} exists but is not a git worktree; remove it to let the task continue`,
      );

    const branchExists =
      (
        await git(checkout, [
          "rev-parse",
          "--verify",
          "--quiet",
          `refs/heads/${branch}`,
        ])
      ).code === 0;
    const baseCommit =
      recorded?.baseCommit ??
      (branchExists
        ? await branchBase(checkout, branch)
        : await defaultTip(checkout));
    const entry = { repo: label, dir: folder, branch, baseCommit, checkout };
    // Record the base before creating anything, so a crash in between keeps the same base.
    this.record(dir, manifest, entry);
    // The task branch exists when an earlier run made it and its folder is gone: `--force` lets git reuse
    // the branch and the registration of that missing folder. Nothing else of the checkout is touched
    // (no prune: the user's own worktrees keep their records).
    const args = branchExists
      ? ["worktree", "add", "--force", path, branch]
      : ["worktree", "add", "-b", branch, path, baseCommit];
    const added = await git(checkout, [...NO_HOOKS, ...args]);
    if (added.code !== 0) {
      throw new WorkspaceError(
        `could not add a worktree of ${label} for the task: ${added.stderr.trim().split("\n").slice(-2).join(" ")}`,
      );
    }
    return entry;
  }

  private record(dir: string, manifest: Manifest, entry: ManifestEntry): void {
    manifest.repos = [
      ...manifest.repos.filter((e) => e.repo !== entry.repo),
      entry,
    ];
    writeManifest(dir, manifest);
  }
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
  options: { force?: boolean } = {},
): Promise<RemovedWorktree[]> {
  const out: RemovedWorktree[] = [];
  for (const wt of taskWorktrees(taskDir)) {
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
