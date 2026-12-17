/**
 * Git worktree workspaces. Each non-deferred repository of the factory gets a worktree of its
 * mapped checkout under the task's workspace folder, on a new branch `ofs/<task>` cut from the
 * checkout's default branch tip (`origin/HEAD`, else `HEAD`). The user's checkout keeps its
 * working tree and current branch: only a worktree and a branch are added to it.
 *
 * One repository: the agent works in that worktree. Several: in the workspace folder, with the
 * worktrees side by side. No repository: a plain folder.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { taskWorkspacePath } from '../exec/home.js';
import type { PreparedWorkspace, WorkspaceProvider, WorkspaceRequest } from '../exec/workspace.js';
import type { RepoRef } from '../model/types.js';
import { git, gitOk, realPath, workTreeRoot } from './git.js';
import { repoLabel } from './remote.js';

/** File in the task folder that records each worktree and its base commit, so a resumed task reuses both. */
export const WORKSPACE_MANIFEST = '.ofs-workspace.json';

interface ManifestEntry {
  repo: string;
  dir: string;
  branch: string;
  baseCommit: string;
}

interface Manifest {
  repos: ManifestEntry[];
}

export class WorkspaceError extends Error {}

/** Never run the user's hooks when adding a worktree. */
const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];

function readManifest(dir: string): Manifest {
  const file = join(dir, WORKSPACE_MANIFEST);
  if (!existsSync(file)) return { repos: [] };
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as Manifest;
    return Array.isArray(value.repos) ? value : { repos: [] };
  } catch {
    return { repos: [] };
  }
}

function writeManifest(dir: string, manifest: Manifest): void {
  const file = join(dir, WORKSPACE_MANIFEST);
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(manifest, null, 2) + '\n');
  renameSync(tmp, file);
}

/** Folder names: the repository name, or `owner-name` (then `forge-owner-name`) when names collide. */
function folderNames(repos: readonly RepoRef[]): string[] {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9._-]+/g, '-');
  const names = repos.map((r) => clean(r.name));
  const dup = (list: string[], i: number) => list.filter((n) => n === list[i]).length > 1;
  const second = names.map((n, i) => (dup(names, i) ? clean(`${repos[i]?.owner}-${repos[i]?.name}`) : n));
  return second.map((n, i) => (dup(second, i) ? clean(`${repos[i]?.codeForge ?? 'repo'}-${repos[i]?.owner}-${repos[i]?.name}`) : n));
}

/** The commit a new task branch starts from: the tip of `origin/HEAD`, else `HEAD`. */
async function defaultTip(checkout: string): Promise<string> {
  for (const ref of ['refs/remotes/origin/HEAD^{commit}', 'HEAD^{commit}']) {
    const result = await git(checkout, ['rev-parse', '--verify', '--quiet', ref]);
    const sha = result.stdout.trim();
    if (result.code === 0 && /^[0-9a-f]{40,64}$/.test(sha)) return sha;
  }
  throw new WorkspaceError(`the checkout at ${checkout} has no commit to start a task branch from`);
}

/** The base of a task branch whose record is lost: where it left the default branch tip. */
async function branchBase(checkout: string, branch: string): Promise<string> {
  const tip = await defaultTip(checkout);
  const base = await git(checkout, ['merge-base', tip, `refs/heads/${branch}`]);
  if (base.code === 0 && base.stdout.trim() !== '') return base.stdout.trim();
  return (await gitOk(checkout, ['rev-parse', `refs/heads/${branch}`])).trim();
}

export interface GitWorktreeOptions {
  /** The checkout of a repository on this machine (from the machine config). */
  checkoutFor: (repo: RepoRef) => string | undefined;
}

export class GitWorktreeWorkspaces implements WorkspaceProvider {
  constructor(private readonly options: GitWorktreeOptions) {}

  async prepare(request: WorkspaceRequest): Promise<PreparedWorkspace> {
    const dir = taskWorkspacePath(request.paths, request.taskId);
    mkdirSync(dir, { recursive: true });
    const repos = request.repositories.filter((r) => !r.deferred);
    if (repos.length === 0) return { cwd: dir, git: false, baseCommit: null };

    // Fail before touching anything when a repository has no checkout.
    const checkouts = repos.map((repo) => {
      const checkout = this.options.checkoutFor(repo);
      if (checkout === undefined) {
        const key = repoLabel(repo);
        throw new WorkspaceError(`repository ${key} has no checkout on this machine. Map it with: ofs checkout ${key} <dir>`);
      }
      if (!existsSync(checkout)) {
        throw new WorkspaceError(`the checkout of ${repoLabel(repo)} at ${checkout} does not exist. Map it again with: ofs checkout ${repoLabel(repo)} <dir>`);
      }
      return checkout;
    });

    const names = folderNames(repos);
    const manifest = readManifest(dir);
    const branch = `ofs/${request.taskId}`;
    const prepared: ManifestEntry[] = [];
    for (const [i, repo] of repos.entries()) {
      const label = repoLabel(repo);
      const path = join(dir, names[i] as string);
      const checkout = checkouts[i] as string;
      const recorded = manifest.repos.find((e) => e.repo === label);
      prepared.push(await this.worktree(checkout, path, branch, label, recorded, dir, manifest));
    }

    if (prepared.length === 1) {
      const only = prepared[0] as ManifestEntry;
      return { cwd: realPath(join(dir, only.dir)), git: true, baseCommit: only.baseCommit };
    }
    return { cwd: realPath(dir), git: false, baseCommit: null };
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
      const baseCommit = recorded?.baseCommit ?? (await gitOk(path, ['rev-parse', 'HEAD'])).trim();
      const entry = { repo: label, dir: folder, branch, baseCommit };
      if (!recorded) this.record(dir, manifest, entry);
      return entry;
    }
    if (existsSync(path)) throw new WorkspaceError(`${path} exists but is not a git worktree; remove it to let the task continue`);

    const branchExists = (await git(checkout, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
    const baseCommit = recorded?.baseCommit ?? (branchExists ? await branchBase(checkout, branch) : await defaultTip(checkout));
    const entry = { repo: label, dir: folder, branch, baseCommit };
    // Record the base before creating anything, so a crash in between keeps the same base.
    this.record(dir, manifest, entry);
    // The task branch exists when an earlier run made it and its folder is gone: `--force` lets git reuse
    // the branch and the registration of that missing folder. Nothing else of the checkout is touched
    // (no prune: the user's own worktrees keep their records).
    const args = branchExists ? ['worktree', 'add', '--force', path, branch] : ['worktree', 'add', '-b', branch, path, baseCommit];
    const added = await git(checkout, [...NO_HOOKS, ...args]);
    if (added.code !== 0) {
      throw new WorkspaceError(`could not add a worktree of ${label} for the task: ${added.stderr.trim().split('\n').slice(-2).join(' ')}`);
    }
    return entry;
  }

  private record(dir: string, manifest: Manifest, entry: ManifestEntry): void {
    manifest.repos = [...manifest.repos.filter((e) => e.repo !== entry.repo), entry];
    writeManifest(dir, manifest);
  }
}
