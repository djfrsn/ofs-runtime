/** Where the paths of a permission request are: inside the workspace, outside it, or in a folder. */
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { PermissionQuery } from "./permissions.js";
import { commandWords } from "./permissions-state.js";
import { holderOf, isTaskFile } from "./permissions-tasks.js";

/** Where a request's paths are relative to the task workspace. */
export type PathLocation = "inside" | "outside";

/** Resolves symlinks of the longest existing prefix, so `/tmp/x` and `/private/tmp/x` compare equal. */
export function canonicalPath(p: string): string {
  let current = path.resolve(p);
  const rest: string[] = [];
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    rest.unshift(path.basename(current));
    current = parent;
  }
  let real = current;
  try {
    real = realpathSync(current);
  } catch {
    // keep the resolved path
  }
  return path.join(real, ...rest);
}

/** Whether the canonical path `target` is `root` or inside it. */
function within(target: string, root: string): boolean {
  return target === root || target.startsWith(root + path.sep);
}

/** `file` resolved against the workspace, links resolved. */
function resolveIn(file: string, workspace: string): string {
  return canonicalPath(
    path.isAbsolute(file) ? file : path.join(workspace, file),
  );
}

/** Where the task's scratch folder is, with the links above it resolved. */
const scratchPlace = (scratch: string): string =>
  path.join(canonicalPath(path.dirname(scratch)), path.basename(scratch));

const isLink = (place: string): boolean =>
  lstatSync(place, { throwIfNoEntry: false })?.isSymbolicLink() === true;

/** Whether a canonical path is in the task's scratch folder. A link in the folder's place is none. */
function inScratch(target: string, scratch: string | undefined): boolean {
  if (scratch === undefined) return false;
  const place = scratchPlace(scratch);
  return within(target, place) && !isLink(place);
}

/** Whether a canonical path is where a link in the place of the task's scratch folder leads. */
function throughLink(target: string, scratch: string | undefined): boolean {
  if (scratch === undefined) return false;
  const place = scratchPlace(scratch);
  const places = [place, canonicalPath(place)];
  return isLink(place) && places.some((p) => within(target, p));
}

/** The folders that hold the files of the factory's tasks, links resolved. */
const taskHolders = (query: PermissionQuery): string[] =>
  (query.tasks ?? []).map(canonicalPath);

/** Whether a path is a file of a task of the factory that the turn may read (`permissions-tasks.ts`). */
const mayRead = (file: string, query: PermissionQuery): boolean =>
  !file.includes("$") &&
  isTaskFile(file, resolveIn(file, query.workspace), taskHolders(query));

/**
 * Whether a path is in the task's scratch folder, or in the machine's temporary folder and neither
 * in the workspace nor among the folders of the factory's tasks (a home under `/tmp` has both there).
 */
export function isBeside(file: string, query: PermissionQuery): boolean {
  if (file.includes("$")) return false;
  const target = resolveIn(file, query.workspace);
  if (inScratch(target, query.scratch)) return true;
  return (
    !throughLink(target, query.scratch) &&
    !within(target, canonicalPath(query.workspace)) &&
    holderOf(target, taskHolders(query)) === undefined &&
    (query.temporary ?? []).some((t) => within(target, canonicalPath(t)))
  );
}

function isInside(file: string, workspace: string): boolean {
  if (file === "/dev/null") return true;
  // A path with a `$` cannot be resolved here; treat it as outside. The words of a command whose
  // expansion can never name a path do not come here: `commandPaths` leaves them out.
  if (file.includes("$")) return false;
  return within(resolveIn(file, workspace), canonicalPath(workspace));
}

/**
 * Every place in `command` where one of `roots` is written, up to the end of that word: a path
 * glued to an option or a prefix (`-d @/x`, `file:/x`) that `commandPaths` does not split out.
 */
function embeddedPaths(command: string, roots: string[]): string[] {
  const found: string[] = [];
  for (const root of roots) {
    for (let at = command.indexOf(root); at !== -1; ) {
      const word = /^[^\s;&|()<>`'"]+/.exec(command.slice(at))?.[0] ?? root;
      found.push(word);
      at = command.indexOf(root, at + root.length);
    }
  }
  return found;
}

/** Every path a command writes below one of `folders`, written as given or with links resolved. */
function writtenUnder(query: PermissionQuery, folders: string[]): string[] {
  if (query.command === undefined) return [];
  const spellings = folders.flatMap((f) => [path.resolve(f), canonicalPath(f)]);
  return embeddedPaths(query.command, [...new Set(spellings)]);
}

/** The kinds of request that may name a file of another task. */
const LOOKS = new Set(["read", "search", "execute"]);

/**
 * Whether a path of the query is inside one of `folders` and not inside the workspace or the
 * task's scratch folder, nor a file of another task in a request that may name one. For a command
 * only absolute paths count, and every spelling of a folder written anywhere in the command: the
 * shell's current folder is not known here, so a relative `..` is not resolved. A path inside one
 * of `except` is none.
 */
export function namesUnder(
  query: PermissionQuery,
  folders: string[],
  except: string[] = [],
): boolean {
  const roots = folders.map((f) => canonicalPath(f));
  const left = except.map((f) => canonicalPath(f));
  const workspace = canonicalPath(query.workspace);
  const named =
    query.kind === "execute"
      ? query.paths.filter((p) => path.isAbsolute(p))
      : query.paths;
  return [...named, ...writtenUnder(query, folders)].some((file) => {
    if (file.includes("$")) return false;
    const target = resolveIn(file, query.workspace);
    return (
      !within(target, workspace) &&
      !inScratch(target, query.scratch) &&
      roots.some((root) => within(target, root)) &&
      !left.some((folder) => within(target, folder)) &&
      !(LOOKS.has(query.kind) && mayRead(file, query))
    );
  });
}

/**
 * Path-like words of a command line: absolute paths, `~` paths, paths with `..` segments and
 * words with a shell expansion (`$HOME/x`, `"$TMPDIR"/..`), which count as outside the workspace.
 * Left out are words that hold only safe expansions, exactly `$?`, `$!`, `$$`, `$#`, `$-` and
 * arithmetic on numbers and these, beside plain text (`SAFE_WORD` in `permissions-state.ts`: no
 * `/`, no other expansion). `$VAR`, `$(command)`, `$@`, `$*`, `$1` and `$?/../x` all count.
 */
export function commandPaths(command: string): string[] {
  const found: string[] = [];
  for (const value of commandWords(command)) {
    if (value.includes("$")) found.push(value);
    // Every name of it as written: `{..,x}/..` tidied away would hide where the shell goes.
    else if (value === "~" || value.startsWith("~/"))
      found.push(homedir() + value.slice(1).replaceAll("/", path.sep));
    else if (value.startsWith("/")) found.push(value);
    else if (
      value === ".." ||
      value.startsWith("../") ||
      value.includes("/../")
    )
      found.push(value);
  }
  return found;
}

/**
 * Where a request's paths are. A file of another task is inside for a file tool that reads it, and
 * outside for a command, which may change it. In a command it is also found glued to an option or
 * in Windows' form, by the runtime's homes (`homes`), where `commandPaths` sees no path; and so is
 * a path through a link in the place of the task's scratch folder.
 */
export function locate(
  query: PermissionQuery,
  homes: string[] = [],
): PathLocation {
  const own = (p: string) => isInside(p, query.workspace) || isBeside(p, query);
  const leadsOut = (p: string) =>
    !own(p) &&
    (mayRead(p, query) ||
      throughLink(resolveIn(p, query.workspace), query.scratch));
  if (query.kind === "execute")
    return query.paths.every(own) && !writtenUnder(query, homes).some(leadsOut)
      ? "inside"
      : "outside";
  const reads = LOOKS.has(query.kind);
  return query.paths.every((p) => own(p) || (reads && mayRead(p, query)))
    ? "inside"
    : "outside";
}
