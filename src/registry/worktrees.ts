/**
 * Git worktree workspaces. Each non-deferred repository of the factory gets a worktree of its
 * mapped checkout under the task's workspace folder, on a new branch — the one the task's
 * `task.created` names (`src/exec/task-branch.ts`: `ofs/<key>-<task>` for a task with a ticket
 * key, else `ofs/<task>`) — cut from the checkout's default branch tip (`origin/HEAD`, else
 * `HEAD`), from the newest commit of the branch its log names (`request.startBranch`), or from the
 * branch of the task this one is started on top of (`request.onto`,
 * docs/delivery.md). The user's checkout keeps its working tree and current branch: only a
 * worktree and a branch are added to it.
 *
 * One repository: the agent works in that worktree. Several: in the workspace folder, with the
 * worktrees side by side. No repository: a plain folder.
 *
 * Reading a task's worktrees back and removing them is `task-worktrees.ts`.
 */
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { TaskOnto } from "../deliver/stack-types.js";
import type { StartAt } from "../exec/branch-choice-types.js";
import { taskWorkspacePath } from "../exec/home.js";
import { folderNames } from "../exec/scratch.js";
import type {
  CommitRequest,
  PreparedWorkspace,
  WorkspaceCommit,
  WorkspaceProvider,
  WorkspaceRequest,
} from "../exec/workspace.js";
import type { RepoRef } from "../model/types.js";
import { taskBranchName } from "../exec/task-branch.js";
import { telemetry } from "../telemetry/telemetry.js";
import {
  git,
  gitOk,
  hasIdentity,
  NO_HOOKS,
  realPath,
  refId,
  UNTRANSLATED,
  workTreeRoot,
  type GitResult,
} from "./git.js";
import { readRef } from "./git-files.js";
import type { LockAsk } from "./git-lock-types.js";
import { branchBase, startPoint } from "./start-point.js";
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

/** Identity of the runtime's commits when the checkout has none configured. */
export const FALLBACK_IDENTITY = {
  name: "ofs-runtime",
  email: "ofs-runtime@localhost",
};

/** Most changed paths listed in a `workspace.committed` event. */
const MAX_PATHS = 50;

/** The commit `path` is on; git's own error when there is none. */
async function headOf(path: string): Promise<string> {
  return (
    readRef(path, "HEAD")?.id ??
    (await gitOk(path, ["rev-parse", "HEAD"])).trim()
  );
}

/** What a commit changes against the one before it: its paths and its lines. */
interface Staged {
  paths: string[];
  /** Lines added and removed, a binary file counting none. */
  added: number;
  removed: number;
}

/** What `commitAll` came to: `staged` says what is in the commit it made, if it made one. */
type CommitTry = GitResult & { staged?: Staged };

/**
 * What is staged in the worktree at `path`, from one command: `git diff --numstat -z` gives
 * `added, removed, path` for each file, and for a renamed one its two names after an empty path.
 */
async function stagedIn(path: string): Promise<Staged> {
  const args = ["--cached", "--numstat", "-z", "-M"];
  const plain = ["--no-ext-diff", "--no-textconv"];
  const fields = (await gitOk(path, ["diff", ...args, ...plain])).split("\0");
  const staged: Staged = { paths: [], added: 0, removed: 0 };
  for (let at = 0; at < fields.length; at += 1) {
    const row = /^(\d+|-)\t(\d+|-)\t([^]*)$/.exec(fields[at] ?? "");
    if (row === null) continue;
    const renamed = row[3] === "";
    if (renamed) at += 2;
    staged.paths.push((renamed ? fields[at] : row[3]) ?? "");
    // A binary file has `-` for both.
    staged.added += Number(row[1]) || 0;
    staged.removed += Number(row[2]) || 0;
  }
  return staged;
}

const NOTHING_TO_COMMIT: CommitTry = { code: 0, stdout: "", stderr: "" };

/**
 * Commits everything in the worktree at `path`, from the first look at it to the commit: tried
 * again after a lock, it finds what somebody else committed meanwhile, and commits nothing twice.
 */
async function commitAll(path: string, message: string): Promise<CommitTry> {
  const status = await gitOk(path, [
    "status",
    "--porcelain",
    "--untracked-files=all",
  ]);
  // A merge the agent resolved to the branch's own side changes no path, and is still to be
  // concluded: without its commit the branch would not hold what it merged.
  const merging = (await refId(path, "MERGE_HEAD")) !== undefined;
  if (status.trim() === "" && !merging) return NOTHING_TO_COMMIT;
  const added = await git(path, ["add", "-A"], undefined, UNTRANSLATED);
  if (added.code !== 0) return added;
  const staged = await stagedIn(path);
  if (staged.paths.length === 0 && (!merging || (await mergeConcluded(path))))
    return NOTHING_TO_COMMIT;
  const identity: string[] = [];
  if (!(await hasIdentity(path)))
    identity.push(
      "-c",
      `user.name=${FALLBACK_IDENTITY.name}`,
      "-c",
      `user.email=${FALLBACK_IDENTITY.email}`,
    );
  const args = [
    ...NO_HOOKS,
    ...identity,
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-q",
    "--no-verify",
    "-m",
    message,
  ];
  const committed = await git(path, args, undefined, UNTRANSLATED);
  return committed.code === 0 ? { ...committed, staged } : committed;
}

/**
 * Whether the merge in progress is in the branch already: a `git commit` that was killed after it
 * moved the branch and before it removed `MERGE_HEAD`. That is then removed, and no second commit
 * is made for the merge.
 */
async function mergeConcluded(path: string): Promise<boolean> {
  const args = ["merge-base", "--is-ancestor", "MERGE_HEAD", "HEAD"];
  if ((await git(path, args)).code !== 0) return false;
  await gitOk(path, ["merge", "--quit"]);
  return true;
}

export interface GitWorktreeOptions {
  /** The checkout of a repository on this machine (from the machine config). */
  checkoutFor: (repo: RepoRef) => string | undefined;
}

/** One worktree `prepare` makes or reuses for a task. */
interface NewWorktree {
  /** The user's checkout the worktree is added to. */
  checkout: string;
  /** Absolute path of the worktree. */
  path: string;
  /** The task's branch. */
  branch: string;
  /** `owner/name` (with the forge when declared) of the repository. */
  label: string;
  /** The task's workspace folder. */
  dir: string;
  manifest: Manifest;
  /** What the manifest already holds for this repository (a resumed task). */
  recorded?: ManifestEntry;
  /** The task this one is on top of: its branch is where this branch starts. */
  onto?: TaskOnto;
  /** The branch the task starts from, when its log names one. */
  startBranch: string | undefined;
  /** The commit a task's branch starts at, in the repository it names (`request.startAt`). */
  startAt: StartAt | undefined;
  /** The branch is that of a new round (`request.newRound`): the worktree there is put on it. */
  newRound: boolean;
  locks: LockAsk | undefined;
}

/** Where a branch nothing is recorded of starts: the commit its task names, or `start-point.ts`. */
async function firstBase(made: NewWorktree): Promise<string> {
  const { checkout, branch, label, startAt } = made;
  if (startAt?.repository === label) return startAt.commit;
  return (await hasBranch(checkout, branch))
    ? branchBase(checkout, branch, made)
    : startPoint(checkout, made);
}

/** Where the task's branch starts when nothing is recorded of it, `there` with its worktree in place. */
async function unrecordedBase(
  made: NewWorktree,
  there: boolean,
): Promise<string> {
  if (!made.newRound) return there ? headOf(made.path) : firstBase(made);
  const { roundBase } = await import("./round-worktree.js");
  const { defaultBranch } = await import("./new-branch.js");
  // The landing is not in the checkout by itself, so the branch is fetched also when it is the
  // default one, which is what naming it does.
  const startBranch = made.startBranch ?? (await defaultBranch(made.checkout));
  return roundBase(made, await firstBase({ ...made, startBranch }));
}

/** Puts the worktree the round before left on the branch of a new one. */
async function toItsRound(made: NewWorktree, base: string): Promise<void> {
  if (!made.newRound) return;
  const { moveToBranch } = await import("./round-worktree.js");
  await moveToBranch(made, base, commitAll);
}

const hasBranch = async (checkout: string, branch: string): Promise<boolean> =>
  (await refId(checkout, `refs/heads/${branch}`)) !== undefined;

/** Runs `git worktree add`; `again` when a killed one left its mark (`half-worktree.ts`). */
async function addWorktree(
  { checkout, path, branch, label, locks }: NewWorktree,
  baseCommit: string,
  again: boolean,
): Promise<void> {
  // Loaded here: `ofs doctor` assembles a factory and makes no worktree.
  const { busyLine, worktreeCommand } = await import("./worktree-command.js");
  // The task branch exists when an earlier run made it and its folder is gone, or when a try that
  // failed had made it: `--force` lets git reuse the branch and the registration of that missing
  // folder. Nothing else of the checkout is touched (no prune: the user's own worktrees keep
  // their records). A worktree made again needs it twice, for the mark of the killed command.
  const add = () =>
    worktreeCommand(checkout, async () => [
      ...NO_HOOKS,
      "worktree",
      "add",
      ...(again ? ["--force", "--force"] : []),
      ...((await hasBranch(checkout, branch))
        ? ["--force", path, branch]
        : ["-b", branch, path, baseCommit]),
    ]);
  // A lock that outlasts the short tries of the command is waited for between two turns, so the
  // other tasks of the checkout go on meanwhile.
  const { throughLocks } = await import("./git-locks.js");
  const added = await throughLocks({ dir: checkout, own: false }, locks, add);
  if (added.code !== 0) {
    // Below the line that names a held lock, git prints advice; the line is what to report.
    const why =
      busyLine(added.stderr) ??
      added.stderr.trim().split("\n").slice(-2).join(" ");
    throw new WorkspaceError(
      `could not add a worktree of ${label} for the task: ${why}`,
    );
  }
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
    // The name the task's own `task.created` recorded when it was created; a task created before
    // that was recorded is on the task id alone, key or no key (decision 404). The manifest
    // never decides it: an agent can write that file, and the name goes on to be the ref a
    // delivery pushes (decision 235).
    const fresh = request.branch ?? taskBranchName(request.taskId);
    const prepared: ManifestEntry[] = [];
    for (const { repo, checkout, name } of named) {
      const label = repoLabel(repo);
      const path = join(dir, name);
      const recorded = manifest.repos.find((e) => e.repo === label);
      const made: NewWorktree = {
        checkout,
        path,
        // A workspace the task's **log** records keeps the branch its commits are on, whatever
        // name this task's creation chose: such a branch is never swapped for another.
        branch: logged.find((r) => r.repository === label)?.branch ?? fresh,
        label,
        dir,
        manifest,
        startBranch: request.startBranch,
        startAt: request.startAt,
        newRound: request.newRound === true,
        locks: request.locks,
      };
      if (recorded !== undefined) made.recorded = recorded;
      if (request.onto !== undefined) made.onto = request.onto;
      const add = () => this.worktree(made);
      prepared.push(await telemetry.span("git.worktree", {}, add));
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
        branch: only.branch,
      };
    }
    // The branch is named only when a worktree of the task is on it, and only when every worktree
    // is on the same one: a name that holds in one of several worktrees is no task branch, and
    // `OFS_TASK_BRANCH` is then empty (docs/execution.md).
    const several: PreparedWorkspace = {
      cwd: realPath(dir),
      git: false,
      baseCommit: null,
      repos: preparedRepos,
    };
    const shared = prepared.every((e) => e.branch === only?.branch);
    if (only !== undefined && shared) several.branch = only.branch;
    return several;
  }

  /**
   * Commits the uncommitted changes of each worktree of the task (`git add -A`, hooks off, no
   * signing prompt), as the checkout's git identity or, when it has none, as `ofs-runtime`.
   * Worktrees without changes get no commit, unless a merge is in progress there, which the commit
   * concludes.
   */
  async commit(request: CommitRequest): Promise<WorkspaceCommit[]> {
    const dir = taskWorkspacePath(request.paths, request.taskId);
    const out: WorkspaceCommit[] = [];
    const entries = this.prepared.get(dir) ?? readManifest(dir).repos;
    for (const entry of entries) {
      const path = join(dir, entry.dir);
      if (!existsSync(path)) continue;
      const { throughLocks } = await import("./git-locks.js");
      const committed = await throughLocks(
        { dir: path, own: true },
        request.locks,
        () => commitAll(path, request.message),
      );
      if (committed.code !== 0) {
        throw new WorkspaceError(
          `could not commit the work of task ${request.taskId} in ${entry.repo}: ${committed.stderr.trim().split("\n").slice(-2).join(" ")}`,
        );
      }
      const { staged } = committed;
      if (staged === undefined) continue;
      const commit = await headOf(path);
      out.push({
        repository: entry.repo,
        dir: entry.dir,
        commit,
        paths: staged.paths.slice(0, MAX_PATHS),
        pathCount: staged.paths.length,
        added: staged.added,
        removed: staged.removed,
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
    const { locks } = request;
    return entries
      .map((e) => ({
        repository: e.repo,
        dir: e.dir,
        path: join(dir, e.dir),
        locks,
      }))
      .filter((w) => existsSync(w.path));
  }

  private async worktree(made: NewWorktree): Promise<ManifestEntry> {
    const { checkout, path, branch, label, dir, manifest, locks } = made;
    // What the manifest holds when a new round begins is of the round before.
    const recorded = made.newRound ? undefined : made.recorded;
    const folder = path.slice(dir.length + 1);
    const { mendWorktree, restartAdd } = await import("./half-worktree.js");
    const again =
      locks !== undefined && (await restartAdd(checkout, path, locks));
    // Reuse: the folder is already the top of a work tree (a resumed task).
    if (
      !again &&
      existsSync(path) &&
      (await workTreeRoot(path)) === realPath(path)
    ) {
      if (locks !== undefined) await mendWorktree(path, locks);
      const baseCommit =
        recorded?.baseCommit ?? (await unrecordedBase(made, true));
      const entry = { repo: label, dir: folder, branch, baseCommit, checkout };
      await toItsRound(made, baseCommit);
      if (!recorded || recorded.checkout === undefined)
        this.record(dir, manifest, entry);
      return entry;
    }
    if (!again && existsSync(path))
      throw new WorkspaceError(
        `${path} exists but is not a git worktree; remove it to let the task continue`,
      );

    const baseCommit =
      recorded?.baseCommit ?? (await unrecordedBase(made, false));
    const entry = { repo: label, dir: folder, branch, baseCommit, checkout };
    // Record the base before creating anything, so a crash in between keeps the same base.
    this.record(dir, manifest, entry);
    await addWorktree(made, baseCommit, again);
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
