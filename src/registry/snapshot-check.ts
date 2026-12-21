/**
 * Whether a copy of a commit (`source-snapshot.ts`) still holds the commit's files, and only them
 * (docs/config.md, D-snapcheck-1): the same paths, and the same contents by git's own object
 * ids, not by size. A copy is verified when a process first uses it and again only when the
 * state of its folder changed (`folderStamp`), so a scheduler's poll reads no file's content.
 */
import { createHash } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  readdirSync,
  type BigIntStats,
} from "node:fs";
import { dirname, join } from "node:path";
import { factorySourcesLog } from "../exec/home.js";

/** One file of a commit, from the top of the repository with `/`, and git's id of its content. */
export interface CommittedFile {
  path: string;
  id: string;
}

/**
 * The copies a process verified, each with the state of its folder (`folderStamp`) when it was:
 * a `Runtime` keeps one for its whole life, so its polls and task starts verify a copy once.
 * `rememberChecked` keeps the 64 most recently used (a busy branch gives a folder per commit).
 */
export type CheckedSnapshots = Map<string, string>;

const CHECKED_LIMIT = 64;

/** Records `dest` as verified at `stamp`, the most recently used, forgetting the oldest. */
export function rememberChecked(
  checked: CheckedSnapshots | undefined,
  dest: string,
  stamp: string,
): void {
  if (checked === undefined) return;
  checked.delete(dest);
  checked.set(dest, stamp);
  for (const oldest of checked.keys()) {
    if (checked.size <= CHECKED_LIMIT) break;
    checked.delete(oldest);
  }
}

/** Every entry under `dir`, from it with `/`, with its `lstat` (a link is not followed). */
function walk(dir: string, base = ""): Array<[string, BigIntStats]> {
  const out: Array<[string, BigIntStats]> = [];
  for (const name of readdirSync(dir).toSorted()) {
    const rel = base === "" ? name : `${base}/${name}`;
    const full = join(dir, name);
    const stat = lstatSync(full, { bigint: true });
    out.push([rel, stat]);
    if (stat.isDirectory()) out.push(...walk(full, rel));
  }
  return out;
}

/**
 * The state of a copy's folder, without reading any file's content: every entry's path, type,
 * size, inode, mode and change and modification times. A write, an added, removed or renamed
 * file changes it (a write sets the change time, which no one sets back by hand).
 */
export function folderStamp(dest: string): string {
  const hash = createHash("sha256");
  for (const [rel, s] of walk(dest)) {
    const kind = s.isFile() ? "f" : s.isDirectory() ? "d" : "o";
    hash.update(
      `${rel}\0${kind}\0${s.size}\0${s.ino}\0${s.mode}\0${s.ctimeNs}\0${s.mtimeNs}\n`,
    );
  }
  return hash.digest("hex");
}

/** git's id of a file's content as a blob: SHA-1, or SHA-256 in a repository that uses it. */
function blobId(file: string, size: bigint, idLength: number): string {
  const hash = createHash(idLength === 64 ? "sha256" : "sha1");
  hash.update(`blob ${size}\0`);
  const fd = openSync(file, "r");
  try {
    const buffer = Buffer.alloc(1 << 20);
    let read = readSync(fd, buffer, 0, buffer.length, null);
    while (read > 0) {
      hash.update(buffer.subarray(0, read));
      read = readSync(fd, buffer, 0, buffer.length, null);
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest("hex");
}

/** Every folder on the way to a file of the commit, from the top of the repository. */
function committedFolders(files: readonly CommittedFile[]): Set<string> {
  const folders = new Set<string>();
  for (const f of files) {
    const parts = f.path.split("/");
    for (let end = 1; end < parts.length; end += 1)
      folders.add(parts.slice(0, end).join("/"));
  }
  return folders;
}

/** Why one entry of the copy's `tree/` is not the commit's; undefined when it is. */
function entryProblem(
  tree: string,
  [rel, stat]: [string, BigIntStats],
  ids: ReadonlyMap<string, string>,
  folders: ReadonlySet<string>,
): string | undefined {
  if (stat.isDirectory())
    return folders.has(rel) ? undefined : `${rel}/ is not in the commit`;
  const id = ids.get(rel);
  if (id === undefined) return `${rel} is not in the commit`;
  if (!stat.isFile()) return `${rel} is not a plain file`;
  const full = join(tree, ...rel.split("/"));
  return blobId(full, stat.size, id.length) === id
    ? undefined
    : `${rel} differs from the commit`;
}

/**
 * Why the copy's own folder, its `tree/` or its `factory-path` is not a plain folder or file (a
 * symbolic link, or gone); undefined when each is.
 */
function linkedPart(dest: string): string | undefined {
  const parts: Array<[string, string, "dir" | "file"]> = [
    ["the copy's folder", dest, "dir"],
    ["tree/", join(dest, "tree"), "dir"],
    ["factory-path", join(dest, "factory-path"), "file"],
  ];
  for (const [what, path, kind] of parts) {
    let plain: boolean;
    try {
      const stat = lstatSync(path);
      plain = kind === "dir" ? stat.isDirectory() : stat.isFile();
    } catch {
      return `${what} is gone`;
    }
    if (!plain)
      return `${what} is not a plain ${kind === "dir" ? "folder" : "file"}`;
  }
  return undefined;
}

/**
 * Why the copy at `dest` is not the commit's files `files` of the factory's folder `prefix`;
 * undefined when it is. Reads every file of the copy.
 */
export function snapshotDifference(
  dest: string,
  prefix: string,
  files: readonly CommittedFile[],
): string | undefined {
  // A link is not followed: the folder's state (`folderStamp`) would be the link's, not what it
  // points to, and an edit behind it would never be verified.
  const linked = linkedPart(dest);
  if (linked !== undefined) return linked;
  let recorded: string;
  try {
    recorded = readFileSync(join(dest, "factory-path"), "utf8");
  } catch {
    return "factory-path is gone";
  }
  if (recorded !== prefix) return "factory-path names another folder";
  const ids = new Map(files.map((f) => [f.path, f.id]));
  const folders = committedFolders(files);
  const tree = join(dest, "tree");
  const seen = new Set<string>();
  for (const entry of walk(tree)) {
    const problem = entryProblem(tree, entry, ids, folders);
    if (problem !== undefined) return problem;
    seen.add(entry[0]);
  }
  const missing = files.find((f) => !seen.has(f.path));
  return missing === undefined ? undefined : `${missing.path} is missing`;
}

/** Appends one line to the log of the copies that were rebuilt (`factorySourcesLog`). */
export function logRebuild(
  env: NodeJS.ProcessEnv,
  what: { name: string; commit: string; dest: string; why: string },
): void {
  const log = factorySourcesLog(env);
  mkdirSync(dirname(log), { recursive: true });
  appendFileSync(
    log,
    `${new Date().toISOString()} factory ${what.name}: the copy of commit ${what.commit} at ${what.dest} did not match the commit (${what.why}); it was rebuilt from git\n`,
  );
}
