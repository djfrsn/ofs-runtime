/**
 * Reading a registered factory from its source (docs/config.md, D-ref-1 to D-ref-3): the
 * working tree of its folder, or the commit a branch of that folder's repository names.
 *
 * A branch is read without a checkout: the commit is resolved with `rev-parse` and the files of
 * the factory's folder at that commit are copied out of git's object store (`ls-tree` and
 * `cat-file --batch`) into `$OFS_HOME/factory-sources/<path hash>/<commit>`, written once and
 * never changed. The user's checkout, index and branch are not touched; only a remote-tracking
 * branch is fetched, which updates that remote-tracking ref and nothing else.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { ofsHome } from "../exec/home.js";
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import { git, gitBytes, type GitResult } from "./git.js";

/** The factory's source cannot be read: no repository, no such branch, a commit not there. */
export class FactorySourceError extends Error {}

/** What a source setting needs: the registered folder and the factory's name, for the messages. */
export interface SourceEntry {
  name: string;
  path: string;
  source?: { branch: string } | undefined;
}

/** A source read: the folder the factory's files are in now, and the record a task keeps. */
export interface SourceRead {
  /** Builds of one key are of the same files: `worktree`, or the commit of a branch. */
  key: string;
  root: string;
  record: FactorySourceRecord;
}

const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];
const FETCH_TIMEOUT_MS = 60_000;

/** A git command that must work, or a `FactorySourceError` in the words of `what`. */
async function gitOrFail(
  cwd: string,
  args: readonly string[],
  what: string,
): Promise<string> {
  let result: GitResult;
  try {
    result = await git(cwd, args);
  } catch (error) {
    throw new FactorySourceError(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (result.code !== 0)
    throw new FactorySourceError(
      `${what}: ${result.stderr.trim() || `git exit ${result.code}`}`,
    );
  return result.stdout.trim();
}

function settingText(entry: SourceEntry, branch: string): string {
  return `factory ${entry.name}: source.branch is ${branch} in the machine config`;
}

function changeHint(entry: SourceEntry): string {
  return `change it with: ofs register ${entry.path} --branch <name> (or --worktree for the working tree)`;
}

/** The remote and branch of a remote-tracking name (`origin/main`), or undefined for a local branch. */
async function remoteOf(
  repo: string,
  branch: string,
): Promise<{ remote: string; name: string } | undefined> {
  const list = await git(repo, ["remote"]);
  const names = list.stdout
    .split("\n")
    .map((n) => n.trim())
    .filter((n) => n !== "")
    .toSorted((a, b) => b.length - a.length);
  const remote = names.find(
    (r) => branch.startsWith(`${r}/`) && branch.length > r.length + 1,
  );
  return remote === undefined
    ? undefined
    : { remote, name: branch.slice(remote.length + 1) };
}

/** Fetches one remote-tracking branch; the reason when it failed. */
async function fetchBranch(
  repo: string,
  remote: string,
  name: string,
): Promise<string | undefined> {
  const result = await git(
    repo,
    [
      ...NO_HOOKS,
      "fetch",
      "--quiet",
      "--no-tags",
      remote,
      `+refs/heads/${name}:refs/remotes/${remote}/${name}`,
    ],
    FETCH_TIMEOUT_MS,
  ).catch((error: unknown) => ({
    code: 1,
    stdout: "",
    stderr: error instanceof Error ? error.message : String(error),
  }));
  if (result.code === 0) return undefined;
  const lines = result.stderr.trim().split("\n");
  return (lines.at(-1) ?? "").trim() || `git exit ${result.code}`;
}

/** The commit a branch names now; a remote-tracking branch is fetched first. */
async function resolveBranch(
  entry: SourceEntry,
  branch: string,
): Promise<{ commit: string; fetchFailed?: string }> {
  const repo = entry.path;
  const inside = await git(repo, ["rev-parse", "--is-inside-work-tree"]).catch(
    () => undefined,
  );
  if (inside?.code !== 0)
    throw new FactorySourceError(
      `${settingText(entry, branch)}, but ${repo} is not in a git repository; ${changeHint(entry)}`,
    );
  const remote = await remoteOf(repo, branch);
  const fetchFailed =
    remote === undefined
      ? undefined
      : await fetchBranch(repo, remote.remote, remote.name);
  const ref =
    remote === undefined ? `refs/heads/${branch}` : `refs/remotes/${branch}`;
  const found = await git(repo, [
    "rev-parse",
    "--verify",
    "--quiet",
    `${ref}^{commit}`,
  ]);
  const commit = found.stdout.trim();
  if (found.code !== 0 || commit === "") {
    const fetchText =
      fetchFailed === undefined ? "" : ` (the fetch failed: ${fetchFailed})`;
    throw new FactorySourceError(
      `${settingText(entry, branch)}, but the repository of ${repo} has no branch ${branch}${fetchText}; ${changeHint(entry)}`,
    );
  }
  return fetchFailed === undefined ? { commit } : { commit, fetchFailed };
}

/** One file of the factory's folder at a commit. */
interface TreeFile {
  mode: string;
  id: string;
  /** Relative to the factory's folder, with `/`. */
  path: string;
}

/** The files of the factory's folder (`prefix`, from the top of the repository) at `commit`. */
async function treeFiles(
  repo: string,
  commit: string,
  prefix: string,
): Promise<TreeFile[]> {
  const args = ["ls-tree", "-r", "-z", "--full-tree", commit];
  if (prefix !== "") args.push("--", prefix);
  const out = await gitOrFail(
    repo,
    args,
    `cannot list the files of commit ${commit}`,
  );
  const files: TreeFile[] = [];
  for (const line of out.split("\0")) {
    const tab = line.indexOf("\t");
    if (tab < 0) continue;
    const [mode = "", type = "", id = ""] = line.slice(0, tab).split(" ");
    // A submodule is a commit of another repository, not a file of this one.
    if (type !== "blob") continue;
    files.push({ mode, id, path: line.slice(tab + 1).slice(prefix.length) });
  }
  return files;
}

/** The contents of the blobs `ids`, in order, from one `git cat-file --batch`. */
async function readBlobs(
  repo: string,
  ids: readonly string[],
): Promise<Buffer[]> {
  const result = await gitBytes(
    repo,
    ["cat-file", "--batch"],
    ids.map((id) => `${id}\n`).join(""),
  );
  if (result.code !== 0)
    throw new FactorySourceError(
      `cannot read the factory's files from git: ${result.stderr.trim()}`,
    );
  const out: Buffer[] = [];
  let at = 0;
  for (const id of ids) {
    const end = result.stdout.indexOf(0x0a, at);
    const header = result.stdout.subarray(at, end).toString("utf8").split(" ");
    const size = Number(header[2]);
    if (end < 0 || header[0] !== id || !Number.isInteger(size))
      throw new FactorySourceError(`cannot read blob ${id} from git`);
    out.push(result.stdout.subarray(end + 1, end + 1 + size));
    at = end + 1 + size + 1;
  }
  return out;
}

/** Where the files of a factory folder at one commit are kept. */
function commitFolder(
  entry: SourceEntry,
  commit: string,
  env: NodeJS.ProcessEnv,
): string {
  const hash = createHash("sha256")
    .update(entry.path)
    .digest("hex")
    .slice(0, 12);
  return join(ofsHome(env), "factory-sources", hash, commit);
}

/** Writes the factory's folder at `commit` to `dest`, whole or not at all. */
async function writeCommitFolder(
  entry: SourceEntry,
  commit: string,
  dest: string,
): Promise<void> {
  const prefix = await gitOrFail(
    entry.path,
    ["rev-parse", "--show-prefix"],
    `factory ${entry.name}: cannot find its folder in its repository`,
  );
  const files = await treeFiles(entry.path, commit, prefix);
  if (!files.some((f) => f.path === "factory.yaml"))
    throw new FactorySourceError(
      `factory ${entry.name}: commit ${commit} has no factory.yaml in ${prefix === "" ? "the top folder" : prefix}`,
    );
  const contents = await readBlobs(
    entry.path,
    files.map((f) => f.id),
  );
  const tmp = `${dest}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    files.forEach((f, i) => {
      const file = join(tmp, ...f.path.split("/"));
      mkdirSync(dirname(file), { recursive: true });
      // A symbolic link is written as a file holding its target, as git does without symlinks.
      writeFileSync(file, contents[i] ?? Buffer.alloc(0));
      if (f.mode === "100755") chmodSync(file, 0o755);
    });
    mkdirSync(dirname(dest), { recursive: true });
    renameSync(tmp, dest);
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    // Another process wrote the same commit first: its copy is the same files.
    if (!existsSync(dest)) throw error;
  }
}

/** The folder holding the factory's files at `commit`, copied out of git the first time. */
async function commitRoot(
  entry: SourceEntry,
  commit: string,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const dest = commitFolder(entry, commit, env);
  if (!existsSync(dest)) await writeCommitFolder(entry, commit, dest);
  return dest;
}

/** One git read that may fail: its trimmed output, or undefined. */
async function maybe(
  cwd: string,
  args: readonly string[],
  extraEnv: Readonly<Record<string, string>> = {},
): Promise<string | undefined> {
  const result = await git(cwd, args, 60_000, extraEnv).catch(() => undefined);
  return result?.code === 0 ? result.stdout.trim() : undefined;
}

/** The state of the working tree a factory is read from: commit, branch, upstream, uncommitted changes. */
async function worktreeRecord(path: string): Promise<FactorySourceRecord> {
  const record: FactorySourceRecord = { source: "worktree" };
  const commit = await maybe(path, [
    "rev-parse",
    "--verify",
    "--quiet",
    "HEAD",
  ]);
  if (commit === undefined || commit === "") return record;
  record.commit = commit;
  const branch = await maybe(path, [
    "symbolic-ref",
    "--quiet",
    "--short",
    "HEAD",
  ]);
  if (branch !== undefined && branch !== "") record.checkedOut = branch;
  const upstream = await maybe(path, [
    "rev-parse",
    "--abbrev-ref",
    "--symbolic-full-name",
    "@{upstream}",
  ]);
  const behind =
    upstream === undefined
      ? undefined
      : await maybe(path, ["rev-list", "--count", "HEAD..@{upstream}"]);
  if (upstream !== undefined && behind !== undefined) {
    record.upstream = upstream;
    record.behind = Number(behind);
  }
  // No optional lock: reading the state must not write the user's index.
  const status = await maybe(
    path,
    ["status", "--porcelain", "--untracked-files=normal", "--", "."],
    { GIT_OPTIONAL_LOCKS: "0" },
  );
  if (status !== undefined) record.dirty = status !== "";
  return record;
}

/**
 * The source a new task reads the factory from: the setting as it is now. `withState: false`
 * leaves the working tree's git state out of the record, for a build no task is created on.
 */
export async function readSource(
  entry: SourceEntry,
  env: NodeJS.ProcessEnv,
  withState = true,
): Promise<SourceRead> {
  const branch = entry.source?.branch;
  if (branch === undefined)
    return {
      key: "worktree",
      root: entry.path,
      record: withState
        ? await worktreeRecord(entry.path)
        : { source: "worktree" },
    };
  const { commit, fetchFailed } = await resolveBranch(entry, branch);
  const record: FactorySourceRecord = { source: "branch", branch, commit };
  if (fetchFailed !== undefined) record.fetchFailed = fetchFailed;
  return { key: commit, root: await commitRoot(entry, commit, env), record };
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
      root: await commitRoot(entry, recorded.commit, env),
      record: recorded,
    };
  return {
    key: "worktree",
    root: entry.path,
    record: recorded ?? { source: "worktree" },
  };
}
