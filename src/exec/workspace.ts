import { mkdirSync } from "node:fs";
import type { TaskOnto } from "../deliver/stack-types.js";
import type { RepoRef } from "../model/types.js";
import { readRef } from "../registry/git-files.js";
import type { LockAsk } from "../registry/git-lock-types.js";
import type { PreparedRepo } from "./events.js";
import type { StartAt } from "./events/task.js";
import { runShellCommand } from "./commands.js";
import { taskWorkspacePath, type FactoryPaths } from "./home.js";
import type { TreeChange, TreeSnapshot } from "./turn-guard-types.js";

/** What a provider gets to prepare a task's working directory. */
export interface WorkspaceRequest {
  /** Paths of the factory under `$OFS_HOME` (the workspaces folder is `paths.workspaces`). */
  paths: FactoryPaths;
  /** The factory's declared repositories (a git worktree provider checks these out). */
  repositories: RepoRef[];
  taskId: string;
  request: string;
  /**
   * The worktrees and base commits the task's log holds, when it holds them (a resumed task).
   * A provider that keeps a manifest of its own takes the bases from here, not from its file
   * (decision 235).
   */
  recorded?: PreparedRepo[];
  /**
   * The name of the task's branch, as its own `task.created` records it (`task-branch.ts`): it
   * carries the task's ticket key when it has one. Absent for a task created before the version that records it (the published 0.2.5 included), and a
   * provider that makes branches then uses `ofs/<task id>`. A provider that already has a branch
   * in `recorded` keeps that one, whatever this says (decision 404).
   */
  branch?: string;
  /**
   * The task this task was started on top of (`ofs run --onto`, from its own `task.created`):
   * its workspace is prepared from that task's branch instead of the default branch, and that
   * branch's tip is this task's base (docs/delivery.md).
   */
  onto?: TaskOnto;
  /**
   * The branch the task starts from and lands on (from its own `task.created`): its newest commit
   * is where the task's branch starts, unless `onto` or `startAt` says otherwise.
   */
  targetBranch?: string;
  /** The commit the task's branch starts at in that repository (from its own `task.created`). */
  startAt?: StartAt;
  /**
   * Set for a round on a new branch that nothing is `recorded` of yet: `branch` starts at the newest
   * commit of the branch the task lands on, and a worktree of the round before is put on it. What is
   * not committed there is first committed to the old branch, so nothing is lost.
   */
  newRound?: true;
  /**
   * How a provider whose git command meets a lock file goes on: it waits for a live one, and
   * removes a dead one through the task's log (`src/registry/git-locks.ts`). Absent: such a
   * command fails as git does, and nothing is removed.
   */
  locks?: LockAsk;
}

export interface PreparedWorkspace {
  /** Working directory of the task's agents and checks. */
  cwd: string;
  /** True when `cwd` is a git work tree of its own; the executor then records HEAD per stage. */
  git: boolean;
  /** The commit the workspace started from, when known. */
  baseCommit: string | null;
  /** The git worktrees the provider prepared, with their bases (absent: the provider has none). */
  repos?: PreparedRepo[];
  /**
   * The task's branch, when the provider made one. A command stage is given it as
   * `OFS_TASK_BRANCH` (docs/execution.md); a provider without branches leaves it out.
   */
  branch?: string;
  /** The task's scratch folder (`scratch.ts`). `prepareWorkspace` makes and sets it, no provider. */
  scratch?: string;
}

/** What a provider gets to commit a stage's work. */
export interface CommitRequest extends WorkspaceRequest {
  message: string;
}

/** One commit the provider made. */
export interface WorkspaceCommit {
  repository: string;
  dir: string;
  commit: string;
  paths: string[];
  pathCount: number;
  /** Lines added and removed against the commit before it, a binary file counting none. */
  added: number;
  removed: number;
}

/**
 * Prepares the working directory of a task. `prepare` is called every time a task is run
 * (also after a crash), so it must be idempotent: the same directory for the same task, and the
 * same `baseCommit`.
 */
export interface WorkspaceProvider {
  prepare(request: WorkspaceRequest): Promise<PreparedWorkspace>;
  /**
   * Optional: commits uncommitted changes in the task's git work trees (one commit per work tree
   * that has changes) and returns the commits made. Plain-directory providers leave it out.
   */
  commit?(request: CommitRequest): Promise<WorkspaceCommit[]>;
  /**
   * Optional, with `changes` and `restore`: the guard of a turn that may not change files
   * (docs/execution.md). The state of each git worktree of the task, cheaply when it is clean.
   */
  snapshot?(request: WorkspaceRequest): Promise<TreeSnapshot[]>;
  /** What changed in each worktree since `before`; empty when nothing did. */
  changes?(
    request: WorkspaceRequest,
    before: readonly TreeSnapshot[],
  ): Promise<TreeChange[]>;
  /** Puts each worktree back as `before` holds it, keeping the files that were untracked then. */
  restore?(
    request: WorkspaceRequest,
    before: readonly TreeSnapshot[],
  ): Promise<void>;
}

/** A plain folder per task: `$OFS_HOME/factories/<id>/workspaces/<task>`. Not a git work tree. */
export class DirectoryWorkspaces implements WorkspaceProvider {
  async prepare(request: WorkspaceRequest): Promise<PreparedWorkspace> {
    const cwd = taskWorkspacePath(request.paths, request.taskId);
    mkdirSync(cwd, { recursive: true });
    return { cwd, git: false, baseCommit: null };
  }
}

/** The variables that point git, started with this process's environment, at another repository. */
const ELSEWHERE = ["GIT_DIR", "GIT_COMMON_DIR"];

/** `git rev-parse HEAD` in `cwd`, or null when there is no commit (or no git). */
export async function headCommit(cwd: string): Promise<string | null> {
  if (ELSEWHERE.every((name) => process.env[name] === undefined)) {
    const known = readRef(cwd, "HEAD");
    if (known !== undefined) return known.id ?? null;
  }
  // The arguments are fixed. Run Git directly under the same timeout and process supervision.
  const result = await runShellCommand(
    { file: "git", args: ["rev-parse", "HEAD"] },
    { cwd, timeoutMs: 15_000 },
  );
  const sha = result.output.trim();
  return result.exitCode === 0 && /^[0-9a-f]{40,64}$/.test(sha) ? sha : null;
}
