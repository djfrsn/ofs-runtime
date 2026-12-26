/**
 * Where the branch a task's work goes to (`named-base.ts`) is in a checkout: for the runner's look
 * at failed tasks (`found-work.ts`) and for `ofs meets` (`meets.ts`).
 */
import { existsSync } from "node:fs";
import { readRef, type RefAnswer } from "../registry/git-files.js";
import type { Place } from "./landed-work.js";
import { REMOTE } from "./target-fetch.js";

/** A target branch as the checkout has it now. */
export type Target = Place["target"];

/** How a ref is read; undefined when the reader cannot say what it names. */
export type ReadRef = (dir: string, ref: string) => RefAnswer | undefined;

/** Where the checkout keeps the remote's branches. */
const TRACKING = `refs/remotes/${REMOTE}/`;
/** The branches tried, in order, in a repository that records no default branch of its remote. */
const USUAL_BRANCHES = ["main", "master"];

/**
 * `branch` with its tip: the remote-tracking branch, else the local one of that name. Undefined
 * when git's files do not say.
 */
function branchTip(
  dir: string,
  branch: string,
  read: ReadRef,
): Target | undefined {
  const tracking = read(dir, `${TRACKING}${branch}`);
  if (tracking === undefined) return undefined;
  const tip = tracking.id ?? read(dir, `refs/heads/${branch}`)?.id;
  return { branch, tip };
}

/**
 * The target in the repository `dir` is in, read from git's files. Undefined when there is none,
 * and for a repository whose refs those files do not say (`git-files.ts`), unless the caller's
 * `read` then asks git: the runner's look does not, as that would start a program at every pass.
 */
export function targetIn(
  dir: string,
  base: string | undefined,
  read: ReadRef = readRef,
): Target | undefined {
  if (!existsSync(dir)) return undefined;
  if (base !== undefined) return branchTip(dir, base, read);
  const head = read(dir, `${TRACKING}HEAD`);
  if (head?.id !== undefined && head.target?.startsWith(TRACKING) === true)
    return { branch: head.target.slice(TRACKING.length), tip: head.id };
  // Not the branch checked out: that may be the one a person finishes the task's work on.
  for (const branch of USUAL_BRANCHES) {
    const found = branchTip(dir, branch, read);
    if (found?.tip !== undefined) return found;
  }
  return undefined;
}
