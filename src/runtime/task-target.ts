/**
 * The branch a new task starts from and lands on (docs/delivery.md, "The branch of a task"),
 * decided once, before the task exists: the one named for it, else the one its factory declares
 * (`x-ofs.deliver.base`). Without either the task has none recorded and is on the default branch.
 * A task that asks for a choice (`auto`) records the factory's here, which it goes on from unless
 * the model that is asked when the task begins chooses another (`branch-choice.ts`).
 */
import { declaredBase } from "../deliver/declared-base.js";
import { TARGET_LOG_TYPES, taskTarget } from "../deliver/state.js";
import type { TaskDescription } from "../exec/events/task.js";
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
): string | undefined => taskTarget(store.eventsOf(parent, TARGET_LOG_TYPES));

/** In place of a branch's name: have a model choose it. */
const AUTO = "auto";

/**
 * The checkouts of the factory's repositories, by label. For a task that asks for `asked`, a
 * factory without a repository and a repository without a checkout are refused; for the factory's
 * own branch the workspace says so, as for a task on the default branch.
 */
function checkoutsOf(
  runtime: Runtime,
  { effective }: FactoryRuntime,
  asked: string | undefined,
): [label: string, checkout: string][] {
  const repos = effective.repositories.filter((repo) => !repo.deferred);
  if (asked !== undefined && repos.length === 0)
    throw new LookupError(
      `factory ${effective.name} has no repository, so a task of it cannot start from ${asked}`,
    );
  const config = runtime.config();
  return repos.flatMap((repo): [string, string][] => {
    const label = repoLabel(repo);
    const checkout = findCheckout(config, repo);
    if (checkout !== undefined) return [[label, checkout]];
    if (asked === undefined) return [];
    throw new LookupError(
      `repository ${label} has no checkout on this machine, so ${asked} cannot be looked up. Map it with: ofs checkout ${label} <dir>`,
    );
  });
}

/**
 * The branch to record, and whether a model is to choose another. Refused (`LookupError`) when a
 * repository of the factory does not have it, with the names that come close.
 */
export async function targetFor(
  runtime: Runtime,
  prepared: FactoryRuntime,
  { targetBranch: asked, startAt }: Pick<NewTask, "targetBranch" | "startAt">,
): Promise<Pick<TaskDescription, "targetBranch" | "chooseBranch">> {
  // A task that starts at a commit looks at what landed there; it is not cut from a branch.
  if (startAt !== undefined) return {};
  if (asked === AUTO) {
    const checkouts = checkoutsOf(runtime, prepared, "a branch chosen for it");
    return {
      targetBranch: await declaredFor(prepared, checkouts),
      chooseBranch: true,
    };
  }
  if (asked === undefined) {
    const checkouts = checkoutsOf(runtime, prepared, undefined);
    return { targetBranch: await declaredFor(prepared, checkouts) };
  }
  const checkouts = checkoutsOf(runtime, prepared, `the branch ${asked}`);
  for (const [label, checkout] of checkouts) {
    const missing = await noSuchBranch(checkout, label, asked);
    if (missing !== undefined)
      throw new LookupError(`${missing.text}. No task was made.`);
  }
  return { targetBranch: asked };
}

/** The branch the factory declares, looked up in every checkout; undefined when it declares none. */
async function declaredFor(
  { effective }: FactoryRuntime,
  checkouts: readonly [label: string, checkout: string][],
): Promise<string | undefined> {
  const branch = declaredBase(effective.blueprint?.root);
  if (branch === undefined) return undefined;
  for (const [label, checkout] of checkouts) {
    const missing = await noSuchBranch(checkout, label, branch);
    // It is not known to be missing when the remote did not answer: the fetch at the start of the
    // work says what is wrong.
    if (missing !== undefined && !missing.unasked)
      throw new LookupError(
        `${missing.text}. The factory declares it (x-ofs.deliver.base). No task was made.`,
      );
  }
  return branch;
}
