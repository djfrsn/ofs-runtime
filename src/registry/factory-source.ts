/**
 * Reading a registered factory from its source (docs/config.md, 414 to 417): the
 * working tree of its folder, or the commit a branch of that folder's repository names.
 *
 * A branch name is resolved as git resolves a short name: a local branch of that name first
 * (`refs/heads/<name>`), else a remote-tracking branch when the name starts with a remote's
 * name (`origin/main`). A remote-tracking branch is fetched first, that one ref and nothing
 * else: the remote's configured mappings are ignored (`--refmap=`), and no tags, submodules,
 * `FETCH_HEAD`, pruning or hooks. The files are read without a checkout
 * (`source-snapshot.ts`), so the user's working tree, index and branch are never touched.
 */
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import { factorySnapshotPath, snapshotFactoryRoot } from "../exec/home.js";
import { telemetry } from "../telemetry/telemetry.js";
import { git } from "./git.js";
import { readRef } from "./git-files.js";
import {
  FactorySourceError,
  NO_REPLACE,
  locateFactory,
  snapshotFactoryYaml,
  snapshotRoot,
  type SourceEntry,
} from "./source-snapshot.js";

import type { CheckedSnapshots } from "./snapshot-check.js";

export { FactorySourceError, type SourceEntry } from "./source-snapshot.js";

/** The branch is there and a viewer, which copies nothing, cannot read its commit yet (417). */
export class NotCopiedError extends FactorySourceError {}

/** A source read: the folder the factory's files are in now, and the record a task keeps. */
export interface SourceRead {
  /** Builds of one key are of the same files: `worktree`, or the commit of a branch. */
  key: string;
  root: string;
  record: FactorySourceRecord;
  /** Read without reaching a remote: validate it without fetching a git component either. */
  offline?: true;
}

/** How a new task's source is read. */
export interface ReadOptions {
  /** Add the working tree's git state to the record. Default true. */
  withState?: boolean;
  /** Fetch a remote-tracking branch first. Default true; a viewer never fetches. */
  fetch?: boolean;
  /**
   * Copy the commit's files out of git when they are not copied yet. Default true; a viewer
   * writes nothing, so a commit not copied yet is a `FactorySourceError` for it.
   */
  copy?: boolean;
  /**
   * The commit the branch was already resolved to, with its fetch, when a new task's factory
   * was chosen by the declarations of that commit: the task is created on it, not on a second
   * resolution (417).
   */
  at?: BranchCommit | undefined;
  /** The copies this process verified already (427). */
  checked?: CheckedSnapshots | undefined;
}

const FETCH_TIMEOUT_MS = 60_000;

function settingText(entry: SourceEntry, branch: string): string {
  return `factory ${entry.name}: source.branch is ${branch} in the machine config`;
}

function changeHint(entry: SourceEntry): string {
  return `change it with: ofs register ${entry.path} --branch <name> (or --worktree for the working tree)`;
}

/** The commit `ref` names, or undefined; replacement objects are ignored. */
async function commitOf(
  repo: string,
  ref: string,
): Promise<string | undefined> {
  // No such ref needs no git; what one names is asked of git, which checks that it is a commit.
  const known = readRef(repo, ref);
  if (known !== undefined && known.id === undefined) return undefined;
  const found = await git(
    repo,
    ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`],
    60_000,
    NO_REPLACE,
  );
  const commit = found.stdout.trim();
  return found.code === 0 && commit !== "" ? commit : undefined;
}

/** The ref a symbolic `ref` points at; undefined for a plain one and for none. */
async function aliasOf(repo: string, ref: string): Promise<string | undefined> {
  const known = readRef(repo, ref);
  if (known !== undefined) return known.target;
  const found = await git(repo, ["symbolic-ref", "--quiet", ref]);
  const target = found.stdout.trim();
  return found.code === 0 && target !== "" ? target : undefined;
}

/**
 * Refuses `ref` when it is a symbolic ref (`origin/HEAD`, an alias of another branch): fetching
 * it would ask the remote for a branch of that name, and the alias would follow whatever it
 * points to locally. Names the branch to set instead.
 */
async function refuseAlias(
  entry: SourceEntry,
  at: { repo: string; branch: string },
  ref: string,
): Promise<void> {
  const { repo, branch } = at;
  const target = await aliasOf(repo, ref);
  if (target === undefined) return;
  const short = target.replace(/^refs\/(?:heads|remotes)\//, "");
  throw new FactorySourceError(
    `${settingText(entry, branch)}, but ${branch} is an alias of ${short}, not a branch; name the branch: ofs register ${entry.path} --branch ${short}`,
  );
}

/** The remote and branch of a remote-tracking name (`origin/main`), or undefined. */
async function remoteOf(
  repo: string,
  branch: string,
): Promise<{ remote: string; name: string } | undefined> {
  const list = await git(repo, ["remote"]);
  const remote = list.stdout
    .split("\n")
    .map((n) => n.trim())
    .filter((n) => n !== "")
    .toSorted((a, b) => b.length - a.length)
    .find((r) => branch.startsWith(`${r}/`) && branch.length > r.length + 1);
  return remote === undefined
    ? undefined
    : { remote, name: branch.slice(remote.length + 1) };
}

/** The arguments of a `git fetch` that moves one remote-tracking branch and no other ref. */
export function trackingFetch(remote: string, name: string): string[] {
  return [
    "fetch",
    "--quiet",
    "--no-tags",
    "--no-recurse-submodules",
    "--no-write-fetch-head",
    "--no-prune",
    "--no-auto-gc",
    "--refmap=",
    remote,
    `+refs/heads/${name}:refs/remotes/${remote}/${name}`,
  ];
}

/**
 * Fetches one remote-tracking branch; why it failed, in words that hold no address or output
 * of the remote (an error of a transport can carry a URL with a credential in it).
 */
async function fetchBranch(
  repo: string,
  remote: string,
  name: string,
): Promise<string | undefined> {
  const args = [
    "-c",
    "core.hooksPath=/dev/null",
    ...trackingFetch(remote, name),
  ];
  const result = await telemetry
    .span("git.fetch", { feature: "task" }, () =>
      git(repo, args, FETCH_TIMEOUT_MS),
    )
    .catch(() => undefined);
  if (result === undefined)
    return `git could not be started to fetch ${remote}`;
  if (result.code === 0) return undefined;
  if (result.code === 124) return `the fetch from ${remote} timed out`;
  return `the fetch from ${remote} failed (git exit ${result.code})`;
}

/** The commit a branch names, and why its fetch failed when it did. */
export interface BranchCommit {
  commit: string;
  fetchFailed?: string;
}

/** The commit a branch names now; a remote-tracking branch is fetched first when `fetch`. */
async function resolveBranch(
  entry: SourceEntry,
  branch: string,
  fetch: boolean,
): Promise<BranchCommit> {
  // The checkout may be on a branch without the factory's folder: git runs from the nearest
  // folder there is (417).
  const repo = (await locateFactory(entry.path))?.repo;
  if (repo === undefined)
    throw new FactorySourceError(
      `${settingText(entry, branch)}, but ${entry.path} is not in a git repository; ${changeHint(entry)}`,
    );
  // A local branch of that name wins, as it does for git itself.
  await refuseAlias(entry, { repo, branch }, `refs/heads/${branch}`);
  const local = await commitOf(repo, `refs/heads/${branch}`);
  if (local !== undefined) return { commit: local };
  await refuseAlias(entry, { repo, branch }, `refs/remotes/${branch}`);
  const remote = await remoteOf(repo, branch);
  const fetchFailed =
    remote === undefined || !fetch
      ? undefined
      : await fetchBranch(repo, remote.remote, remote.name);
  const commit =
    remote === undefined
      ? undefined
      : await commitOf(repo, `refs/remotes/${branch}`);
  if (commit === undefined) {
    const why = fetchFailed === undefined ? "" : ` (${fetchFailed})`;
    throw new FactorySourceError(
      `${settingText(entry, branch)}, but the repository of ${entry.path} has no branch ${branch}${why}; ${changeHint(entry)}`,
    );
  }
  return fetchFailed === undefined ? { commit } : { commit, fetchFailed };
}

/**
 * The source a new task reads the factory from: the setting as it is now. `withState: false`
 * leaves the working tree's git state out of the record, for a build no task is created on;
 * `fetch: false` reads a remote-tracking branch as it was last fetched, and the read is
 * `offline`: its validation fetches no git component either (`ofs doctor --offline`).
 */
export async function readSource(
  entry: SourceEntry,
  env: NodeJS.ProcessEnv,
  options: ReadOptions = {},
): Promise<SourceRead> {
  const read = await sourceNow(entry, env, options);
  if (options.fetch === false) read.offline = true;
  return read;
}

async function sourceNow(
  entry: SourceEntry,
  env: NodeJS.ProcessEnv,
  options: ReadOptions,
): Promise<SourceRead> {
  const branch = entry.source?.branch;
  if (branch === undefined) {
    // Loaded when a task records the state: a build no task is created on reads none (373).
    const record: FactorySourceRecord =
      options.withState === false
        ? { source: "worktree" }
        : await (await import("./worktree-state.js")).worktreeRecord(
            entry.path,
          );
    return { key: "worktree", root: entry.path, record };
  }
  const { commit, fetchFailed } =
    options.at ?? (await resolveBranch(entry, branch, options.fetch !== false));
  const record: FactorySourceRecord = { source: "branch", branch, commit };
  if (fetchFailed !== undefined) record.fetchFailed = fetchFailed;
  const root =
    options.copy === false
      ? copiedRoot(entry, branch, commit, env)
      : await snapshotRoot(entry, commit, env, {
          offline: options.fetch === false,
          checked: options.checked,
        });
  return { key: commit, root, record };
}

/** The copy of `commit` when it was written already; a viewer writes none (417). */
function copiedRoot(
  entry: SourceEntry,
  branch: string,
  commit: string,
  env: NodeJS.ProcessEnv,
): string {
  const root = snapshotFactoryRoot(
    factorySnapshotPath(entry.path, commit, env),
  );
  if (root !== undefined) return root;
  throw new NotCopiedError(
    `factory ${entry.name}: branch ${branch} names commit ${commit.slice(0, 12)}, whose files are not copied yet; they are copied when a task is created on it or by: ofs register ${entry.path}`,
  );
}

/**
 * The source an existing task reads the factory from: the commit its log records for a branch,
 * else the working tree (also for a task created before the source was recorded). A change of
 * the setting does not move a task (415).
 */
export async function readTaskSource(
  entry: SourceEntry,
  recorded: FactorySourceRecord | undefined,
  env: NodeJS.ProcessEnv,
  checked?: CheckedSnapshots,
): Promise<SourceRead> {
  if (recorded?.source === "branch" && recorded.commit !== undefined)
    return {
      key: recorded.commit,
      root: await snapshotRoot(entry, recorded.commit, env, { checked }),
      record: recorded,
    };
  return {
    key: "worktree",
    root: entry.path,
    record: recorded ?? { source: "worktree" },
  };
}

/**
 * The text of `factory.yaml` on the factory's source branch (no copy), for choosing a factory by
 * the repositories it declares, and the commit it was read at: fetched first with `fetch`, else
 * as last fetched (and then nothing is fetched at all, `readEnv`). When it cannot be read, why:
 * the chooser names it rather than say only that no factory matched.
 */
export async function branchFactoryYaml(
  entry: SourceEntry & { source: { branch: string } },
  fetch = false,
): Promise<{ text: string; at: BranchCommit } | { problem: string }> {
  const branch = entry.source.branch;
  try {
    const at = await resolveBranch(entry, branch, fetch);
    const text = await snapshotFactoryYaml(entry, at.commit, !fetch);
    return text === undefined
      ? {
          problem: `factory ${entry.name}: commit ${at.commit.slice(0, 12)} of branch ${branch} has no factory.yaml in its folder`,
        }
      : { text, at };
  } catch (error) {
    if (error instanceof FactorySourceError) return { problem: error.message };
    throw error;
  }
}
