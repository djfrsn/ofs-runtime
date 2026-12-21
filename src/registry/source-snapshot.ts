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
import {
  chmodSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { factorySnapshotPath } from "../exec/home.js";
import { git, gitBytes, type GitResult } from "./git.js";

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
    const key = hostKey(f.path);
    const other = seen.get(key);
    if (other !== undefined)
      return `${JSON.stringify(other)} and ${JSON.stringify(f.path)} would be one file on a case-insensitive file system`;
    seen.set(key, f.path);
  }
  return undefined;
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
    NO_REPLACE,
  );
  if (result.code !== 0)
    throw new FactorySourceError(
      `cannot read the factory's files from git (git exit ${result.code})`,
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

/** Writes `files` under `tmp`; every file must land inside it. */
function writeFiles(
  tmp: string,
  files: readonly TreeFile[],
  contents: readonly Buffer[],
): void {
  const base = resolve(tmp) + sep;
  files.forEach((f, i) => {
    const file = resolve(tmp, ...f.path.split("/"));
    if (!file.startsWith(base))
      throw new FactorySourceError(`${f.path} is outside the factory's folder`);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents[i] ?? Buffer.alloc(0), { flag: "wx" });
    if (f.mode === "100755") chmodSync(file, 0o755);
  });
}

/** Writes the factory's folder at `commit` to `dest`, whole or not at all. */
async function writeSnapshot(
  entry: SourceEntry,
  commit: string,
  dest: string,
): Promise<void> {
  const prefix = (
    await gitOrFail(
      entry.path,
      ["rev-parse", "--show-prefix"],
      `factory ${entry.name}: cannot find its folder in its repository`,
    )
  ).trim();
  const files = await treeFiles(entry.path, commit, prefix);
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
  const contents = await readBlobs(
    entry.path,
    files.map((f) => f.id),
  );
  const tmp = `${dest}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFiles(tmp, files, contents);
    mkdirSync(dirname(dest), { recursive: true });
    renameSync(tmp, dest);
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    // Another process wrote the same commit first: its copy is the same files.
    if (!existsSync(dest)) throw error;
  }
}

/** The folder holding the factory's files at `commit`, copied out of git the first time. */
export async function snapshotRoot(
  entry: SourceEntry,
  commit: string,
  env: NodeJS.ProcessEnv,
): Promise<string> {
  const dest = factorySnapshotPath(entry.path, commit, env);
  if (!existsSync(dest)) await writeSnapshot(entry, commit, dest);
  return dest;
}

/** The text of the factory's `factory.yaml` at `commit`, read from git; undefined when there is none. */
export async function snapshotFactoryYaml(
  entry: SourceEntry,
  commit: string,
): Promise<string | undefined> {
  const prefix = (
    await git(entry.path, ["rev-parse", "--show-prefix"]).catch(() => undefined)
  )?.stdout.trim();
  if (prefix === undefined) return undefined;
  const result = await git(
    entry.path,
    ["cat-file", "blob", `${commit}:${prefix}factory.yaml`],
    60_000,
    NO_REPLACE,
  ).catch(() => undefined);
  return result?.code === 0 ? result.stdout : undefined;
}
