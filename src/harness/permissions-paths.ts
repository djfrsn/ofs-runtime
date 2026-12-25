/** Where the paths of a permission request are: inside the workspace, outside it, or in a folder. */
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { PermissionQuery } from "./permissions.js";
import { commandWords } from "./permissions-state.js";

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

/** Whether a canonical path is in the task's scratch folder. A link in the folder's place is none. */
function inScratch(target: string, scratch: string | undefined): boolean {
  if (scratch === undefined) return false;
  const above = canonicalPath(path.dirname(scratch));
  return within(target, path.join(above, path.basename(scratch)));
}

/**
 * Whether a path is in the task's scratch folder, or in the machine's temporary folder and not in
 * the workspace (a home under `/tmp` has its workspaces there).
 */
export function isBeside(file: string, query: PermissionQuery): boolean {
  if (file.includes("$")) return false;
  const target = resolveIn(file, query.workspace);
  if (inScratch(target, query.scratch)) return true;
  return (
    !within(target, canonicalPath(query.workspace)) &&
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

/**
 * Whether a path of the query is inside one of `folders` and not inside the workspace or the
 * task's scratch folder. For a command only absolute paths count, and every spelling of a folder written anywhere in the
 * command: the shell's current folder is not known here, so a relative `..` is not resolved.
 */
export function namesUnder(query: PermissionQuery, folders: string[]): boolean {
  const roots = folders.map((f) => canonicalPath(f));
  const workspace = canonicalPath(query.workspace);
  const named =
    query.kind === "execute"
      ? query.paths.filter((p) => path.isAbsolute(p))
      : query.paths;
  const written =
    query.command === undefined
      ? []
      : embeddedPaths(query.command, [
          ...new Set([...folders.map((f) => path.resolve(f)), ...roots]),
        ]);
  return [...named, ...written].some((file) => {
    if (file.includes("$")) return false;
    const target = resolveIn(file, query.workspace);
    return (
      !within(target, workspace) &&
      !inScratch(target, query.scratch) &&
      roots.some((root) => within(target, root))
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
    else if (value === "~" || value.startsWith("~/"))
      found.push(path.join(homedir(), value.slice(1)));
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

export function locate(query: PermissionQuery): PathLocation {
  return query.paths.every(
    (p) => isInside(p, query.workspace) || isBeside(p, query),
  )
    ? "inside"
    : "outside";
}
