/**
 * The files of a registered factory's folder at one commit, copied out of git's objects into
 * `$OFS_HOME/factory-sources/<hash>/<commit>` (docs/config.md, D-ref-1, D-ref-4). Nothing is
 * checked out: `ls-tree` lists the folder and `cat-file --batch` reads the files, with git's
 * object replacement turned off so the recorded commit is the files that run. The copy is
 * written whole into a temporary folder and renamed into place, once per commit.
 *
 * A path that would not be the same file on every machine is refused before anything is
 * written: a name with `\` or `:`, an empty, `.` or `..` part, a symbolic link (the loader
 * refuses those in a working tree too), and two names that one case-insensitive file system
 * would take for the same file.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { factorySnapshotPath } from "../exec/home.js";
import { BlobWriter } from "./blob-writer.js";
import { git, gitStream, type GitResult } from "./git.js";

/** The factory's source cannot be read: no repository, no such branch, a file it cannot copy. */
export class FactorySourceError extends Error {}

/** What reading a source needs: the registered folder, and the factory's name for the messages. */
export interface SourceEntry {
  name: string;
  path: string;
  source?: { branch: string } | undefined;
}

/** Git reads that ignore `refs/replace`: the commit id names the files it holds (D-ref-4). */
export const NO_REPLACE = { GIT_NO_REPLACE_OBJECTS: "1" } as const;

/** A git command that must work, or a `FactorySourceError` in the words of `what`. */
async function gitOrFail(
  cwd: string,
  args: readonly string[],
  what: string,
): Promise<string> {
  let result: GitResult;
  try {
    result = await git(cwd, args, 60_000, NO_REPLACE);
  } catch (error) {
    throw new FactorySourceError(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (result.code !== 0)
    throw new FactorySourceError(`${what} (git exit ${result.code})`);
  return result.stdout;
}

/** git's one line of output without its line end; a folder name may begin or end with a space. */
function lineOf(out: string): string {
  return out.replace(/\r?\n$/, "");
}

/**
 * Where git finds the factory's folder: a folder of its repository to run git in (`repo`), and
 * the folder's path from the top of the repository (`dir/`, or "" at the top). Found from the
 * nearest folder there is, so a checkout of a branch that does not hold the factory's folder
 * still reads it from the source branch (D-ref-4). Undefined outside a git work tree.
 */
export async function locateFactory(
  path: string,
): Promise<{ repo: string; prefix: string } | undefined> {
  let repo = path;
  while (!existsSync(repo)) {
    const up = dirname(repo);
    if (up === repo) return undefined;
    repo = up;
  }
  const found = await git(repo, ["rev-parse", "--show-prefix"]).catch(
    () => undefined,
  );
  if (found?.code !== 0) return undefined;
  // The part of the path the checkout does not hold, as a path in the repository.
  const missing = relative(repo, path)
    .split(sep)
    .filter((p) => p !== "");
  const prefix = `${lineOf(found.stdout)}${missing.map((p) => `${p}/`).join("")}`;
  return { repo, prefix };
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
  // The folder's name is a path, not a pattern: `[` or `*` in it matches only itself.
  const args = [
    "--literal-pathspecs",
    "ls-tree",
    "-r",
    "-z",
    "--full-tree",
    commit,
  ];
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

/** One part of a path that is not the same plain name everywhere. */
const BAD_PART = /[\\:]/;

/** The name one case-insensitive, normalizing file system gives a path (Windows, macOS). */
function hostKey(path: string): string {
  return path
    .normalize("NFC")
    .toLowerCase()
    .split("/")
    .map((part) => part.replace(/[. ]+$/, ""))
    .join("/");
}

/**
 * Two names of the tree that one case-insensitive file system takes for one: the file's path
 * itself or any folder on the way to it (`workers/author/a.md` beside `workers/Author/b.md`
 * would merge two folders). `seen` holds every path and folder met so far, by its host key.
 */
function aliasProblem(
  seen: Map<string, string>,
  parts: readonly string[],
): string | undefined {
  for (let end = 1; end <= parts.length; end += 1) {
    const path = parts.slice(0, end).join("/");
    const key = hostKey(path);
    const other = seen.get(key);
    if (other !== undefined && other !== path)
      return `${JSON.stringify(other)} and ${JSON.stringify(path)} would be one ${end === parts.length ? "file" : "folder"} on a case-insensitive file system`;
    // A file's own path is unique in a tree; met again, it is a folder shared by two files.
    if (other === undefined) seen.set(key, path);
  }
  return undefined;
}

/** Why the files cannot be copied as they are; undefined when they can. */
function treeProblem(files: readonly TreeFile[]): string | undefined {
  const seen = new Map<string, string>();
  for (const f of files) {
    if (f.mode === "120000")
      return `${f.path} is a symbolic link; a factory read from a branch holds plain files only`;
    const parts = f.path.split("/");
    if (
      parts.some((p) => p === "" || p === "." || p === ".." || BAD_PART.test(p))
    )
      return `${JSON.stringify(f.path)} is not a plain relative file name`;
    const alias = aliasProblem(seen, parts);
    if (alias !== undefined) return alias;
  }
  return undefined;
}

/**
 * Writes `files` under `tmp` from one `git cat-file --batch`, each file as its bytes arrive;
 * every file must land inside `tmp`.
 */
async function copyFiles(
  repo: string,
  tmp: string,
  files: readonly TreeFile[],
): Promise<void> {
  mkdirSync(tmp, { recursive: true });
  const writer = new BlobWriter(tmp, files);
  const code = await gitStream(
    repo,
    ["cat-file", "--batch"],
    {
      input: files.map((f) => `${f.id}\n`).join(""),
      onData: (chunk) => writer.push(chunk),
    },
    NO_REPLACE,
  );
  try {
    writer.finish();
  } catch (error) {
    throw new FactorySourceError(
      `cannot copy the factory's files from git: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (code !== 0)
    throw new FactorySourceError(
      `cannot read the factory's files from git (git exit ${code})`,
    );
}

/** Writes the factory's folder at `commit` to `dest`, whole or not at all. */
async function writeSnapshot(
  entry: SourceEntry,
  commit: string,
  dest: string,
): Promise<void> {
  const at = await locateFactory(entry.path);
  if (at === undefined)
    throw new FactorySourceError(
      `factory ${entry.name}: cannot find its folder in a git repository`,
    );
  const { repo, prefix } = at;
  const files = await treeFiles(repo, commit, prefix);
  const where = prefix === "" ? "the top folder" : prefix;
  if (!files.some((f) => f.path === "factory.yaml"))
    throw new FactorySourceError(
      `factory ${entry.name}: commit ${commit} has no factory.yaml in ${where}`,
    );
  const problem = treeProblem(files);
  if (problem !== undefined)
    throw new FactorySourceError(
      `factory ${entry.name}: commit ${commit} cannot be read: ${problem}`,
    );
  const tmp = `${dest}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await copyFiles(repo, tmp, files);
    renameSync(tmp, dest);
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    // Another process wrote the same commit first: its copy is the same files.
    if (!existsSync(dest)) throw error;
  }
}

/**
 * The folder holding the factory's files at `commit`, copied out of git the first time. A copy
 * that lost its `factory.yaml` (removed in part by hand) is removed and copied again: a copy is
 * only a cache of git's objects.
 */
export async function snapshotRoot(
  entry: SourceEntry,
  commit: string,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const dest = factorySnapshotPath(entry.path, commit, env);
  if (existsSync(dest) && !existsSync(join(dest, "factory.yaml")))
    rmSync(dest, { recursive: true, force: true });
  if (!existsSync(dest)) await writeSnapshot(entry, commit, dest);
  return dest;
}

/** The text of the factory's `factory.yaml` at `commit`, read from git; undefined when there is none. */
export async function snapshotFactoryYaml(
  entry: SourceEntry,
  commit: string,
): Promise<string | undefined> {
  const at = await locateFactory(entry.path);
  if (at === undefined) return undefined;
  const { repo, prefix } = at;
  const result = await git(
    repo,
    ["cat-file", "blob", `${commit}:${prefix}factory.yaml`],
    60_000,
    NO_REPLACE,
  ).catch(() => undefined);
  return result?.code === 0 ? result.stdout : undefined;
}
