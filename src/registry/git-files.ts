/**
 * What git keeps in plain files, read without starting git: where a folder's repository is, and
 * the commit `HEAD`, `MERGE_HEAD` or a branch names (gitrepository-layout(5),
 * 732). A launch of git costs 12 ms, and 72 ms on Windows; these reads cost none.
 *
 * Every function answers what git would, or `undefined`: **ask git**, which each caller then does
 * (`refId` in `git.ts` is the plain case). It is undefined for
 * anything this file does not know: another ref storage or hash, a setting that moves the work
 * tree, a file that is a link or not in the documented form, a ref name with unusual characters,
 * a repository of another user (git refuses it unless `safe.directory` names it; not checked on
 * Windows, where Node cannot read a file's owner). Nothing is remembered: each call reads the
 * files as they are now, because another process may move a branch at any time.
 */
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { inflateSync } from "node:zlib";

/** The repository a folder is in. */
export interface Repository {
  /** The real path of the top of the work tree. */
  top: string;
  /** The folder's path from the top, as `git rev-parse --show-prefix` gives it: `a/b/`, or "". */
  prefix: string;
  /** The git directory of this work tree (its own one, for a linked worktree). */
  gitDir: string;
  /** The git directory every worktree of the repository shares. */
  commonDir: string;
}

/** What a ref names. No `id`: there is no such ref, or it points at a branch with no commit. */
export interface RefAnswer {
  id?: string;
  /** The ref a symbolic one points at (`refs/heads/main` for `HEAD` on `main`). */
  target?: string;
}

/** Variables that change where git looks for a repository. */
const DISCOVERY = [
  "GIT_CEILING_DIRECTORIES",
  "GIT_DISCOVERY_ACROSS_FILESYSTEM",
];

/**
 * A repository config this file does not read around: an extension (`refStorage`, `objectFormat`,
 * `worktreeConfig`), a format version git added since, `core.worktree`, and `core.bare` unless
 * false. A key is matched in any section, also on the line of its header; a branch or remote whose
 * name holds such a word is not one.
 */
const UNKNOWN_CONFIG =
  /^\s*(?:\[.*\]\s*)?(?:\[\s*extensions\b|worktree\b|repositoryformatversion\b(?!\s*=\s*[01]\s*$)|bare\b(?!\s*=\s*false\s*$))/im;

/** The refs read here: plain names, every one valid to `git check-ref-format`. */
const SHARED_REF =
  /^(?!.*\.\.)refs\/(?:heads|remotes|tags)(?:\/(?!\.)[A-Za-z0-9._@+=#-]+(?<!\.)(?<!\.lock))+$/;
/** Whether `name` is a full ref name of the plain kind, which `git check-ref-format` accepts. */
export const isPlainRef = (name: string): boolean => SHARED_REF.test(name);

/** The refs each worktree has its own of. */
const OWN_REFS: ReadonlySet<string> = new Set(["HEAD", "MERGE_HEAD"]);

const PACKED_LINE = /^(?:#.*|\^[0-9a-f]{40}|[0-9a-f]{40} \S+)$/;
/** git follows a symbolic ref this many times. */
const MAX_DEPTH = 5;

/** The text of a plain file; null when there is no such file; undefined for anything else. */
function plainFile(path: string): string | null | undefined {
  try {
    return lstatSync(path).isFile() ? readFileSync(path, "utf8") : undefined;
  } catch (error) {
    const code =
      error instanceof Error && "code" in error ? error.code : undefined;
    return code === "ENOENT" || code === "ENOTDIR" ? null : undefined;
  }
}

function isFolder(path: string): boolean {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
}

/** Whether this user owns every path, as git asks before it reads a repository. */
function owned(paths: readonly string[]): boolean {
  const user = process.geteuid?.();
  return (
    user === undefined || paths.every((path) => lstatSync(path).uid === user)
  );
}

/** The git directory `.git` is, or the one it names (a linked worktree, a submodule). */
export function gitDirOf(dotGit: string): string | undefined {
  if (isFolder(dotGit)) return dotGit;
  const named = /^gitdir: ([^\r\n]+)[\r\n]*$/.exec(plainFile(dotGit) ?? "");
  return named?.[1] === undefined
    ? undefined
    : resolve(dirname(dotGit), named[1]);
}

/** The repository whose `.git` is in `top`, when it is one this file knows how to read. */
function openedAt(top: string, start: string): Repository | undefined {
  const dotGit = join(top, ".git");
  const gitDir = gitDirOf(dotGit);
  if (gitDir === undefined || !owned([top, dotGit, gitDir])) return undefined;
  const shared = plainFile(join(gitDir, "commondir"));
  if (shared === undefined) return undefined;
  const commonDir =
    shared === null ? gitDir : resolve(gitDir, shared.replace(/[\r\n]+$/, ""));
  const config = plainFile(join(commonDir, "config")) ?? undefined;
  if (config === undefined || UNKNOWN_CONFIG.test(config)) return undefined;
  // What git asks of a folder before it takes it for a git directory.
  if (!isFolder(join(commonDir, "objects"))) return undefined;
  if (!isFolder(join(commonDir, "refs"))) return undefined;
  const below = relative(top, start);
  const prefix = below === "" ? "" : `${below.split(sep).join("/")}/`;
  // git may print a name outside ASCII in another Unicode form (`core.precomposeUnicode`).
  if (/[^ -~]/.test(prefix)) return undefined;
  const repo = { top, prefix, gitDir, commonDir };
  return refIn(repo, "HEAD") === undefined ? undefined : repo;
}

/**
 * The repository `dir` is in, found as git finds it: the nearest folder upwards with a `.git`, on
 * the same file system. "none" when there is none; undefined: ask git.
 */
export function repositoryAt(dir: string): Repository | "none" | undefined {
  if (DISCOVERY.some((name) => process.env[name] !== undefined))
    return undefined;
  try {
    const start = realpathSync.native(dir);
    const { dev } = statSync(start);
    if (!isFolder(start)) return undefined;
    for (let at = start; ; at = dirname(at)) {
      if (existsSync(join(at, ".git"))) return openedAt(at, start);
      // Perhaps a git directory itself (a bare repository, or inside `.git`), or a broken `.git`.
      if (existsSync(join(at, "HEAD")) || plainFile(join(at, ".git")) !== null)
        return undefined;
      const up = dirname(at);
      if (up === at) return "none";
      if (process.platform !== "win32" && statSync(up).dev !== dev)
        return "none";
    }
  } catch {
    return undefined;
  }
}

/** A ref that has no file of its own, looked up in `packed-refs`. */
function packedRef(commonDir: string, name: string): RefAnswer | undefined {
  const text = plainFile(join(commonDir, "packed-refs"));
  if (text === undefined) return undefined;
  for (const line of (text ?? "").split("\n")) {
    if (line === "") continue;
    if (!PACKED_LINE.test(line)) return undefined;
    if (line.slice(41) === name) return { id: line.slice(0, 40) };
  }
  return {};
}

/** What a ref with no file of its own names. */
function withoutFile(repo: Repository, name: string): RefAnswer | undefined {
  // A folder without `HEAD` is no git directory: git looks further up for one.
  if (name === "HEAD") return undefined;
  // No merge is in progress.
  if (name === "MERGE_HEAD") return {};
  // git writes `packed-refs` before it removes a ref's file, so reading it second misses none.
  return packedRef(repo.commonDir, name);
}

function refIn(
  repo: Repository,
  name: string,
  depth = 0,
): RefAnswer | undefined {
  const own = OWN_REFS.has(name);
  if (depth > MAX_DEPTH || !(own || SHARED_REF.test(name))) return undefined;
  const text = plainFile(join(own ? repo.gitDir : repo.commonDir, name));
  if (text === undefined) return undefined;
  if (text === null) return withoutFile(repo, name);
  const target = /^ref:\s*(refs\/\S+)\s*$/.exec(text)?.[1];
  if (target !== undefined) {
    const last = refIn(repo, target, depth + 1);
    return last === undefined ? undefined : { target, ...last };
  }
  const id = /^[0-9a-f]{40}(?=\s|$)/.exec(text)?.[0];
  return id === undefined || /^0+$/.test(id) ? undefined : { id };
}

/**
 * Whether the repository `dir` is in has the commit `id` in a file of its own, as git writes a new
 * one. False says nothing, so ask git: the commit may be in a pack, or in another repository's
 * objects.
 */
export function hasLooseCommit(dir: string, id: string): boolean {
  const repo = repositoryAt(dir);
  if (repo === undefined || repo === "none") return false;
  const file = join(repo.commonDir, "objects", id.slice(0, 2), id.slice(2));
  try {
    // An object starts with its kind, its size and a zero byte.
    return /^commit \d+\0/.test(inflateSync(readFileSync(file)).toString());
  } catch {
    return false;
  }
}

/**
 * What `name` (`HEAD`, `MERGE_HEAD` or a full name under `refs/heads`, `refs/remotes` or
 * `refs/tags`) names in the repository `dir` is in, now: its `id` is what
 * `git rev-parse --verify --quiet <name>` prints. Undefined: ask git.
 */
export function readRef(dir: string, name: string): RefAnswer | undefined {
  const repo = repositoryAt(dir);
  if (repo === "none") return {};
  return repo === undefined ? undefined : refIn(repo, name);
}
