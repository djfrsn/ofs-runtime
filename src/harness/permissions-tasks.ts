/**
 * The files of the factory's other tasks, which a stage's turn may read and not change
 * (D-scratch-4): what is in a task's worktrees and scratch folder, or in the folder of a
 * task without worktrees. What the runtime keeps beside the worktrees is none of them.
 */
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { WORKSPACE_MANIFEST } from "../exec/home.js";

/** The folder of `holders` (canonical paths) that a canonical path is in or is. */
export const holderOf = (
  target: string,
  holders: readonly string[],
): string | undefined =>
  holders.find((h) => target === h || target.startsWith(h + path.sep));

/**
 * Whether a shell may make another folder of a word than its text says: a glob or a brace in a path
 * that also goes up, or in a name that may become `..` (`.*`, `.{.,x}`), and on POSIX a backslash,
 * which the shell takes out.
 */
const mayLeadElsewhere = (word: string): boolean =>
  (path.sep === "/" && word.includes("\\")) ||
  (/[*?[{]/.test(word) &&
    /(?:^|[\\/{,])\.(?:\.(?:$|[\\/},])|[*?[{])/.test(word));

/** A name that a shell may make the runtime's record of, which begins with a dot. */
const MAY_BE_RECORD = /[{}]|^\..*[*?[]/;

function isFile(file: string): boolean {
  try {
    return statSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Whether `target`, the canonical path of `file` as the request writes it, is a task's file and not
 * one of the runtime's. The folder that holds a task's worktrees is not, since a search of it reads
 * the runtime's record there.
 */
export function isTaskFile(
  file: string,
  target: string,
  holders: readonly string[],
): boolean {
  const holder = holderOf(target, holders);
  if (holder === undefined || mayLeadElsewhere(file)) return false;
  const [task = "", entry] = target.slice(holder.length + 1).split(path.sep);
  if (task === "" || MAY_BE_RECORD.test(task)) return false;
  const folder = path.join(holder, task);
  const worktrees = existsSync(path.join(folder, WORKSPACE_MANIFEST));
  if (entry === undefined) return !worktrees && existsSync(folder);
  if (MAY_BE_RECORD.test(entry)) return false;
  if (entry.toLowerCase().startsWith(WORKSPACE_MANIFEST)) return false;
  // Every file beside the worktrees is the runtime's, whatever spelling names it.
  return !(worktrees && isFile(path.join(folder, entry)));
}
