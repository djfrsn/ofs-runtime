/**
 * The files of a registered factory's folder at one commit, copied out of git's objects into
 * `$OFS_HOME/factory-sources/<hash>/<commit>` (docs/config.md, 414, 417). Nothing is
 * checked out: `ls-tree` lists the files and `cat-file --batch` reads them, with git's object
 * replacement turned off so the recorded commit is the files that run. The copy is written whole
 * into a temporary folder and renamed into place, once per commit, and verified against the
 * commit before it is reused (`snapshot-check.ts`, 427).
 *
 * The copy keeps the repository's layout under `tree/`, and `factory-path` names the factory's
 * folder in it: beside the factory's folder it holds each folder of the same repository its
 * `x-ofs.sources` names by a relative `path` (`../components`), at the same commit, so the
 * factory finds its components where it would in the working tree.
 *
 * A path that would not be the same file on every machine is refused before anything is
 * written: a name that is not valid UTF-8, a name with `\` or `:`, an empty, `.` or `..` part, a
 * symbolic link (the loader refuses those in a working tree too), and two names that one
 * case-insensitive file system would take for the same file.
 */
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import {
  SNAPSHOT_FILES,
  factorySnapshotPath,
  snapshotFactoryRoot,
} from "../exec/home.js";
import { git, gitStream, unlinkedFolder } from "./git.js";
import { repositoryAt } from "./git-files.js";
import type { CheckedSnapshots } from "./snapshot-check.js";

/** The factory's source cannot be read: no repository, no such branch, a file it cannot copy. */
export class FactorySourceError extends Error {}

/** What reading a source needs: the registered folder, and the factory's name for the messages. */
export interface SourceEntry {
  name: string;
  path: string;
  source?: { branch: string } | undefined;
}

/** Git reads that ignore `refs/replace`: the commit id names the files it holds (417). */
export const NO_REPLACE = { GIT_NO_REPLACE_OBJECTS: "1" } as const;

/**
 * The environment of a git read. `offline` (`ofs doctor --offline`, a viewer) also turns off the
 * lazy fetch of a partial clone: an object the clone does not hold is reported, not fetched.
 */
function readEnv(offline: boolean): Record<string, string> {
  return offline ? { ...NO_REPLACE, GIT_NO_LAZY_FETCH: "1" } : NO_REPLACE;
}

/** git's one line of output without its line end; a folder name may begin or end with a space. */
function lineOf(out: string): string {
  return out.replace(/\r?\n$/, "");
}

/** `git rev-parse --show-prefix` in `dir`; undefined outside a git work tree. */
async function prefixOf(dir: string): Promise<string | undefined> {
  const known = repositoryAt(dir);
  if (known !== undefined) return known === "none" ? undefined : known.prefix;
  const found = await git(dir, ["rev-parse", "--show-prefix"]).catch(
    () => undefined,
  );
  return found?.code === 0 ? lineOf(found.stdout) : undefined;
}

/**
 * Where git finds the factory's folder: a folder of its repository to run git in (`repo`), and
 * the folder's path from the top of the repository (`dir/`, or "" at the top). Found from the
 * nearest folder there is, so a checkout of a branch that does not hold the factory's folder
 * still reads it from the source branch (417). A symbolic link the checkout put on the way
 * is not followed: the path in the repository is the registered one, whatever a link points
 * to. Undefined outside a git work tree.
 */
export async function locateFactory(
  path: string,
): Promise<{ repo: string; prefix: string } | undefined> {
  const repo = unlinkedFolder(path);
  if (repo === undefined) return undefined;
  const found = await prefixOf(repo);
  if (found === undefined) return undefined;
  // The part of the path the checkout does not hold, as a path in the repository.
  const missing = relative(repo, path)
    .split(sep)
    .filter((p) => p !== "");
  const prefix = `${found}${missing.map((p) => `${p}/`).join("")}`;
  return { repo, prefix };
}

/** One file of the copy at a commit. */
interface TreeFile {
  mode: string;
  id: string;
  /** From the top of the repository, with `/`. */
  path: string;
}

/**
 * Decodes a name git listed; a name that is not valid UTF-8 has no one name on every machine.
 * A leading byte-order mark is part of the name, not dropped (`ignoreBOM`).
 */
const UTF8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** One entry of `ls-tree -z` output, or why its name cannot be copied. */
function treeEntry(bytes: Buffer): TreeFile | { problem: string } | undefined {
  const tab = bytes.indexOf(0x09);
  if (tab < 0) return undefined;
  const [mode = "", type = "", id = ""] = bytes
    .subarray(0, tab)
    .toString("latin1")
    .split(" ");
  // A submodule is a commit of another repository, not a file of this one.
  if (type !== "blob") return undefined;
  const name = bytes.subarray(tab + 1);
  try {
    return { mode, id, path: UTF8.decode(name) };
  } catch {
    return {
      problem: `${JSON.stringify(name.toString("utf8"))} is not a valid UTF-8 file name`,
    };
  }
}

/**
 * The files under `paths` (from the top of the repository; none for all of it) at `commit`,
 * or why one of their names cannot be copied.
 */
async function treeFiles(
  at: { repo: string; offline: boolean },
  commit: string,
  paths: readonly string[],
): Promise<{ files: TreeFile[]; problem?: string }> {
  // A folder's name is a path, not a pattern: `[` or `*` in it matches only itself.
  const args = ["--literal-pathspecs", "ls-tree", "-r", "-z", "--full-tree"];
  args.push(commit, "--", ...paths);
  const chunks: Buffer[] = [];
  const code = await gitStream(
    at.repo,
    args,
    { input: "", onData: (chunk) => chunks.push(chunk) > 0 },
    readEnv(at.offline),
  ).catch(() => -1);
  if (code !== 0)
    throw new FactorySourceError(
      `cannot list the files of commit ${commit} (git exit ${code})`,
    );
  const out = Buffer.concat(chunks);
  const files: TreeFile[] = [];
  let start = 0;
  while (start < out.length) {
    const end = out.indexOf(0, start);
    const entry = treeEntry(out.subarray(start, end < 0 ? out.length : end));
    start = end < 0 ? out.length : end + 1;
    if (entry === undefined) continue;
    if ("problem" in entry) return { files, problem: entry.problem };
    files.push(entry);
  }
  return { files };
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

const isLink = ({ mode }: TreeFile): boolean => mode === "120000";

/** Why the files cannot be copied as they are; undefined when they can. */
function treeProblem(files: readonly TreeFile[]): string | undefined {
  const seen = new Map<string, string>();
  for (const f of files) {
    if (isLink(f))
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
  at: { repo: string; offline: boolean },
  tmp: string,
  files: readonly TreeFile[],
): Promise<void> {
  mkdirSync(tmp, { recursive: true });
  // Loaded when a commit is copied: a commit copied already, and a read of it, write nothing (373).
  const { BlobWriter } = await import("./blob-writer.js");
  const writer = new BlobWriter(tmp, files);
  const code = await gitStream(
    at.repo,
    ["cat-file", "--batch"],
    {
      input: files.map((f) => `${f.id}\n`).join(""),
      onData: (chunk) => writer.push(chunk),
    },
    readEnv(at.offline),
  );
  const hint = offlineHint(at.offline);
  try {
    writer.finish();
  } catch (error) {
    throw new FactorySourceError(
      `cannot copy the factory's files from git: ${error instanceof Error ? error.message : String(error)}${hint}`,
    );
  }
  if (code !== 0)
    throw new FactorySourceError(
      `cannot read the factory's files from git (git exit ${code})${hint}`,
    );
}

/** An `x-ofs.sources` entry naming a git repository; any other entry with a `path` is a folder. */
const gitSourceSchema = z.object({ git: z.string() });
const pathSourceSchema = z.object({ path: z.string() });
const sourcesSchema = z.object({
  "x-ofs": z.object({ sources: z.array(z.unknown()) }),
});

/**
 * The folders of the same repository the factory's `x-ofs.sources` names by a relative `path`
 * (from the factory's folder `prefix`), from the top of the repository: copied beside the
 * factory so its components resolve at the same commit. A path outside the repository, an
 * absolute one and one inside the factory's folder are left out.
 */
function sourceFolders(text: string, prefix: string): string[] {
  let data: unknown;
  try {
    data = parse(text);
  } catch {
    return [];
  }
  const found = sourcesSchema.safeParse(data);
  if (!found.success) return [];
  const folders = new Set<string>();
  for (const entry of found.data["x-ofs"].sources) {
    const declared = pathSourceSchema.safeParse(entry);
    if (!declared.success || gitSourceSchema.safeParse(entry).success) continue;
    const full = repositoryPath(prefix, declared.data.path);
    if (full === undefined) continue;
    if (prefix !== "" && `${full}/`.startsWith(prefix)) continue;
    folders.add(full);
  }
  return [...folders];
}

/** The folders of the factory's files (`prefix/`), by its `factory.yaml`; none: all of the repository. */
export function factoryFolders(text: string, prefix: string): string[] {
  const folders = sourceFolders(text, prefix);
  return prefix === "" || folders.includes(".")
    ? []
    : [prefix, ...folders.map((folder) => `${folder}/`)];
}

/** A folder standing for the top of the repository, to resolve a path as the loader does. */
const TOP = resolve(sep, "repository-top");

/**
 * Where a source `path` of the factory in `prefix` is, from the top of the repository with `/`
 * (`.` for the top itself): resolved exactly as the component resolver resolves it on this
 * machine (`src/resolve/sources`), so `..\components` is the same folder on Windows. Undefined
 * outside the repository.
 */
function repositoryPath(prefix: string, path: string): string | undefined {
  const factory = resolve(TOP, ...prefix.split("/").filter((p) => p !== ""));
  const rel = relative(TOP, resolve(factory, ...path.split("/")));
  if (rel === "") return ".";
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
    return undefined;
  return rel.split(sep).join("/");
}

/** A partial clone holds no file it has not fetched yet, and an offline read fetches none. */
function offlineHint(offline: boolean): string {
  return offline ? " (a partial clone fetches missing files only online)" : "";
}

/**
 * The text of `factory.yaml` at `commit`, read from git; undefined when the commit has none.
 * A file the commit has but the repository cannot give (a partial clone offline) is an error.
 */
export async function factoryYamlAt(
  at: { repo: string; prefix: string; offline: boolean },
  commit: string,
): Promise<string | undefined> {
  const env = readEnv(at.offline);
  const found = await git(
    at.repo,
    ["rev-parse", "--verify", "--quiet", `${commit}:${at.prefix}factory.yaml`],
    60_000,
    env,
  ).catch(() => undefined);
  const id = found?.code === 0 ? found.stdout.trim() : "";
  if (id === "") return undefined;
  const result = await git(
    at.repo,
    ["cat-file", "blob", id],
    60_000,
    env,
  ).catch(() => undefined);
  if (result?.code === 0) return result.stdout;
  throw new FactorySourceError(
    `cannot read ${at.prefix}factory.yaml of commit ${commit} from git${offlineHint(at.offline)}`,
  );
}

/** The files a copy of `commit` holds, and where git reads them. */
interface CommittedTree {
  at: { repo: string; prefix: string; offline: boolean };
  files: TreeFile[];
}

/**
 * The files of the factory's folder at `commit`, and of the folders its `x-ofs.sources` names
 * beside it: what a copy of the commit holds, listed from git.
 */
async function committedTree(
  entry: SourceEntry,
  commit: string,
  offline: boolean,
): Promise<CommittedTree> {
  const found = await locateFactory(entry.path);
  if (found === undefined)
    throw new FactorySourceError(
      `factory ${entry.name}: cannot find its folder in a git repository`,
    );
  return treeOf({ ...found, offline }, entry.name, commit);
}

/**
 * `committedTree` of the factory called `name` in a place of a repository found already. A
 * symbolic link is refused, or with `links` put there and left out of the files.
 */
export async function treeOf(
  at: CommittedTree["at"],
  name: string,
  commit: string,
  links?: TreeFile[],
): Promise<CommittedTree> {
  const { prefix } = at;
  const where = prefix === "" ? "the top folder" : prefix;
  const text = await factoryYamlAt(at, commit);
  if (text === undefined)
    throw new FactorySourceError(
      `factory ${name}: commit ${commit} has no factory.yaml in ${where}`,
    );
  const paths = factoryFolders(text, prefix);
  const listed = await treeFiles(at, commit, paths);
  const files = links ? listed.files.filter((f) => !isLink(f)) : listed.files;
  links?.push(...listed.files.filter(isLink));
  const problem = listed.problem ?? treeProblem(files);
  if (problem !== undefined)
    throw new FactorySourceError(
      `factory ${name}: commit ${commit} cannot be read: ${problem}`,
    );
  return { at, files };
}

/** Writes the factory's files at `commit` (listed as `tree`) to `dest`, whole or not at all. */
export async function writeSnapshot(
  dest: string,
  tree: CommittedTree,
): Promise<void> {
  const { at, files } = tree;
  const tmp = `${dest}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await copyFiles(at, join(tmp, "tree"), files);
    // Every file and its size, so a copy that lost or cut a file is not taken for whole.
    const sizes = files.map((f) => [
      f.path,
      statSync(join(tmp, "tree", ...f.path.split("/"))).size,
    ]);
    writeFileSync(join(tmp, SNAPSHOT_FILES), JSON.stringify(sizes));
    writeFileSync(join(tmp, "factory-path"), at.prefix);
    renameSync(tmp, dest);
  } catch (error) {
    rmSync(tmp, { recursive: true, force: true });
    // Another process wrote the same commit first: its copy is the same files.
    if (snapshotFactoryRoot(dest) === undefined) throw error;
  }
}

/** How `snapshotRoot` reads a commit. */
export interface SnapshotOptions {
  /** Read only what the repository holds (`readEnv`). */
  offline?: boolean;
  /** The copies this process verified already: one whose folder is unchanged is not read again. */
  checked?: CheckedSnapshots | undefined;
}

/**
 * The folder holding the factory's files at `commit`, copied out of git the first time. Before a
 * copy is reused it is verified against the commit (427): the same paths and the same
 * contents by git's object ids. A copy that is not whole (a part removed by hand) or does not
 * match is removed, copied again and the rebuild logged: a copy is only a cache of git's
 * objects. A copy `checked` holds with its folder unchanged is not verified again.
 */
export async function snapshotRoot(
  entry: SourceEntry,
  commit: string,
  env: NodeJS.ProcessEnv,
  options: SnapshotOptions = {},
): Promise<string> {
  const offline = options.offline === true;
  const { checked } = options;
  const dest = factorySnapshotPath(entry.path, commit, env);
  // Loaded when a commit's copy is read: a command that reads no branch loads no check (373).
  const check = await import("./snapshot-check.js");
  const whole = snapshotFactoryRoot(dest);
  let why: string | undefined;
  let tree: CommittedTree | undefined;
  if (whole !== undefined) {
    const stamp = check.folderStamp(dest);
    const verified = checked?.get(dest) === stamp;
    if (!verified) {
      tree = await committedTree(entry, commit, offline);
      why = check.snapshotDifference(dest, tree.at.prefix, tree.files);
    }
    if (why === undefined) {
      check.rememberChecked(checked, dest, stamp);
      return whole;
    }
  } else if (existsSync(dest)) why = "it is not whole";
  rmSync(dest, { recursive: true, force: true });
  await writeSnapshot(
    dest,
    tree ?? (await committedTree(entry, commit, offline)),
  );
  if (why !== undefined)
    check.logRebuild(env, { name: entry.name, commit, dest, why });
  const root = snapshotFactoryRoot(dest);
  if (root === undefined)
    throw new FactorySourceError(
      `factory ${entry.name}: the copy of commit ${commit} is not whole`,
    );
  check.rememberChecked(checked, dest, check.folderStamp(dest));
  return root;
}

/**
 * The text of the factory's `factory.yaml` at `commit`, read from git; undefined when there is
 * none. `offline` reads only what the repository holds.
 */
export async function snapshotFactoryYaml(
  entry: SourceEntry,
  commit: string,
  offline: boolean,
): Promise<string | undefined> {
  const found = await locateFactory(entry.path);
  if (found === undefined) return undefined;
  return factoryYamlAt({ ...found, offline }, commit);
}
