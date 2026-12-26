/**
 * The branch a new task starts from and lands on (docs/delivery.md, "The branch of a task"),
 * decided once, before the task exists: the one named for it, else the one its factory declares
 * (`x-ofs.deliver.base`). Without either the task has none recorded and is on the default branch.
 */
import { declaredBase } from "../deliver/declared-base.js";
import { taskTarget } from "../deliver/state.js";
import { noSuchBranch } from "../registry/remote-branch.js";
import { findCheckout } from "../registry/registry.js";
import { repoLabel } from "../registry/remote.js";
import type { NewTask } from "./new-task.js";
import { LookupError } from "./records.js";
import type { FactoryRuntime, Runtime } from "./runtime.js";

/** The branch of a task on top of `parent`: what the parent lands on, the child lands on after it. */
export const targetOfParent = (
  { store }: FactoryRuntime,
  parent: string,
): string | undefined => taskTarget(store.eventsOf(parent, ["task.created"]));

/**
 * The branch to record. Refused (`LookupError`) when a repository of the factory does not have it,
 * with the names that come close.
 */
export async function targetFor(
  runtime: Runtime,
  { effective }: FactoryRuntime,
  { targetBranch: named, startAt }: Pick<NewTask, "targetBranch" | "startAt">,
): Promise<string | undefined> {
  // A task that starts at a commit looks at what landed there; it is not cut from a branch.
  if (startAt !== undefined) return undefined;
  const branch = named ?? declaredBase(effective.blueprint?.root);
  if (branch === undefined) return undefined;
  const repos = effective.repositories.filter((repo) => !repo.deferred);
  if (named !== undefined && repos.length === 0)
    throw new LookupError(
      `factory ${effective.name} has no repository, so a task of it cannot start from the branch ${named}`,
    );
  const config = runtime.config();
  for (const repo of repos) {
    const label = repoLabel(repo);
    const checkout = findCheckout(config, repo);
    if (checkout === undefined) {
      // For the factory's own branch the workspace says so, as for a task on the default branch.
      if (named === undefined) continue;
      throw new LookupError(
        `repository ${label} has no checkout on this machine, so its branch ${named} cannot be looked up. Map it with: ofs checkout ${label} <dir>`,
      );
    }
    const missing = await noSuchBranch(checkout, label, branch);
    // The factory's own branch is not known to be missing when the remote did not answer: the
    // fetch at the start of the work says what is wrong.
    if (missing === undefined || (missing.unasked && named === undefined))
      continue;
    const by =
      named === undefined
        ? " The factory declares it (x-ofs.deliver.base)."
        : "";
    throw new LookupError(`${missing.text}.${by} No task was made.`);
  }
  return branch;
}
