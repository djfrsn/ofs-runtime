/**
 * Which branch a task's work goes to, and where that branch is in a checkout: for the runner's look
 * at failed tasks (`found-work.ts`) and for `ofs meets` (`meets.ts`).
 */
import { existsSync } from "node:fs";
import { deliverSettings, rawDeliver } from "../deliver/settings.js";
import { taskOnto } from "../deliver/state.js";
import type { OfsEvent } from "../exec/events.js";
import { factoryCopy } from "../exec/factory-copy.js";
import { type DigestedFactory, factoryState } from "../exec/factory-digest.js";
import type { Store } from "../exec/store.js";
import type { Scope } from "../model/types.js";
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

/** The target branches the stages of a scope declare (`x-ofs.deliver.base`). */
function declaredBases(scope: Scope): string[] {
  return Object.values(scope.stages).flatMap((stage) => {
    const base = deliverSettings(rawDeliver(stage.ext), stage.name)?.base;
    const inside = stage.kind === "scope" ? declaredBases(stage.scope) : [];
    return base === undefined ? inside : [base, ...inside];
  });
}

/** The runtime's copy of the factory's files the task ran under, when there is one. */
export function filesOf(
  store: Store,
  taskId: string,
): DigestedFactory | undefined {
  const { digest } = factoryState(store, taskId);
  return digest === undefined ? undefined : factoryCopy(store, digest);
}

/**
 * The branch the task's work goes to, when something names it: the one its last delivery or
 * target sync recorded, else the one its factory's files declare. Not the branch of the task it
 * was started on top of: that one is itself on its way to the default branch.
 */
export function namedBase(
  files: DigestedFactory | undefined,
  events: readonly OfsEvent[],
): string | undefined {
  let recorded: string | undefined;
  for (const event of events)
    if (
      event.type === "deliver.pull_request" ||
      event.type === "deliver.synced"
    )
      recorded = event.payload.base ?? recorded;
  if (recorded !== undefined && recorded !== taskOnto(events)?.branch)
    return recorded;
  const root = files?.blueprint?.root;
  const declared = new Set(root === undefined ? [] : declaredBases(root));
  // Stages that name different branches do not say which one this task was for.
  return declared.size === 1 ? [...declared][0] : undefined;
}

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
