/**
 * Reading a registered factory from its source (docs/config.md, D-ref-1 to D-ref-4): the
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
import { git } from "./git.js";
import {
  FactorySourceError,
  NO_REPLACE,
  snapshotFactoryYaml,
  snapshotRoot,
  type SourceEntry,
} from "./source-snapshot.js";
import { worktreeRecord } from "./worktree-state.js";

export { FactorySourceError, type SourceEntry } from "./source-snapshot.js";

/** A source read: the folder the factory's files are in now, and the record a task keeps. */
export interface SourceRead {
  /** Builds of one key are of the same files: `worktree`, or the commit of a branch. */
  key: string;
  root: string;
  record: FactorySourceRecord;
}

/** How a new task's source is read. */
export interface ReadOptions {
  /** Add the working tree's git state to the record. Default true. */
  withState?: boolean;
  /** Fetch a remote-tracking branch first. Default true; a viewer never fetches. */
  fetch?: boolean;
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
  const found = await git(
    repo,
    ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`],
    60_000,
    NO_REPLACE,
  );
  const commit = found.stdout.trim();
  return found.code === 0 && commit !== "" ? commit : undefined;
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

/**
 * Fetches one remote-tracking branch; why it failed, in words that hold no address or output
 * of the remote (an error of a transport can carry a URL with a credential in it).
 */
async function fetchBranch(
  repo: string,
  remote: string,
  name: string,
): Promise<string | undefined> {
  const result = await git(
    repo,
    [
      "-c",
      "core.hooksPath=/dev/null",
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
    ],
    FETCH_TIMEOUT_MS,
  ).catch(() => undefined);
  if (result === undefined)
    return `git could not be started to fetch ${remote}`;
  if (result.code === 0) return undefined;
  if (result.code === 124) return `the fetch from ${remote} timed out`;
  return `the fetch from ${remote} failed (git exit ${result.code})`;
}

/** The commit a branch names now; a remote-tracking branch is fetched first when `fetch`. */
async function resolveBranch(
  entry: SourceEntry,
  branch: string,
  fetch: boolean,
): Promise<{ commit: string; fetchFailed?: string }> {
  const repo = entry.path;
  const inside = await git(repo, ["rev-parse", "--is-inside-work-tree"]).catch(
    () => undefined,
  );
  if (inside?.code !== 0)
    throw new FactorySourceError(
      `${settingText(entry, branch)}, but ${repo} is not in a git repository; ${changeHint(entry)}`,
    );
  // A local branch of that name wins, as it does for git itself.
  const local = await commitOf(repo, `refs/heads/${branch}`);
  if (local !== undefined) return { commit: local };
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
      `${settingText(entry, branch)}, but the repository of ${repo} has no branch ${branch}${why}; ${changeHint(entry)}`,
    );
  }
  return fetchFailed === undefined ? { commit } : { commit, fetchFailed };
}

/**
 * The source a new task reads the factory from: the setting as it is now. `withState: false`
 * leaves the working tree's git state out of the record, for a build no task is created on;
 * `fetch: false` reads a remote-tracking branch as it was last fetched.
 */
export async function readSource(
  entry: SourceEntry,
  env: NodeJS.ProcessEnv,
  options: ReadOptions = {},
): Promise<SourceRead> {
  const branch = entry.source?.branch;
  if (branch === undefined)
    return {
      key: "worktree",
      root: entry.path,
      record:
        options.withState === false
          ? { source: "worktree" }
          : await worktreeRecord(entry.path),
    };
  const { commit, fetchFailed } = await resolveBranch(
    entry,
    branch,
    options.fetch !== false,
  );
  const record: FactorySourceRecord = { source: "branch", branch, commit };
  if (fetchFailed !== undefined) record.fetchFailed = fetchFailed;
  return { key: commit, root: await snapshotRoot(entry, commit, env), record };
}

/**
 * The source an existing task reads the factory from: the commit its log records for a branch,
 * else the working tree (also for a task created before the source was recorded). A change of
 * the setting does not move a task (D-ref-2).
 */
export async function readTaskSource(
  entry: SourceEntry,
  recorded: FactorySourceRecord | undefined,
  env: NodeJS.ProcessEnv,
): Promise<SourceRead> {
  if (recorded?.source === "branch" && recorded.commit !== undefined)
    return {
      key: recorded.commit,
      root: await snapshotRoot(entry, recorded.commit, env),
      record: recorded,
    };
  return {
    key: "worktree",
    root: entry.path,
    record: recorded ?? { source: "worktree" },
  };
}

/**
 * The text of `factory.yaml` on the factory's source branch as last fetched (no fetch, no copy),
 * for choosing a factory by the repositories it declares; undefined when it cannot be read.
 */
export async function branchFactoryYaml(
  entry: SourceEntry,
): Promise<string | undefined> {
  const branch = entry.source?.branch;
  if (branch === undefined) return undefined;
  try {
    const { commit } = await resolveBranch(entry, branch, false);
    return await snapshotFactoryYaml(entry, commit);
  } catch {
    return undefined;
  }
}
