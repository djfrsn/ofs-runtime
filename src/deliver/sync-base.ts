/**
 * The branch a target sync merges (`x-ofs.deliver.sync`, docs/delivery.md): the one the pull
 * request will be opened or updated against, by the delivery's own rule. A task on top of another
 * task targets its parent's branch while the parent's pull request is open, and the stage's base
 * or the remote's default branch once it is not (`planStack`, `stackBase`); so a
 * stacked task is synced with what it will land on, as any other task is. The base an open pull
 * request really has — GitHub may refuse to retarget one in a stack (decision 320) — is read from
 * the forge, never guessed from the log.
 */
import type { OfsEvent } from "../exec/events.js";
import type { Identities } from "../identity/tokens.js";
import { actingIdentity } from "./identity.js";
import { PROGRAM_TIMEOUT_MS, programPath } from "./programs.js";
import type { DeliverSpec } from "./settings.js";
import { planStack, stackBase } from "./stack.js";
import { findPullRequest } from "./pr.js";
import { taskDelivery, taskOnto } from "./state.js";
import {
  toolRunner,
  stopped,
  type DeliveryTarget,
  type Step,
} from "./target.js";

/** What the branch of a sync is read from. */
export interface SyncBranchAsk {
  target: DeliveryTarget;
  spec: DeliverSpec;
  events: readonly OfsEvent[];
  logOf: (taskId: string) => readonly OfsEvent[];
  identities?: Identities | undefined;
  /** The cleaned environment of a tool the runtime runs. */
  env: NodeJS.ProcessEnv;
}

/**
 * The branch the pull request goes against: `deliveryTarget`'s base for a task that is on top of
 * no task or whose stage declares a base, else the parent's branch while the parent's own pull
 * request is open (read with `gh`, as the identity the delivery acts as). Once the task's pull
 * request is open, the forge is asked which base it has: when that is not the one the delivery
 * asks for, the sync before the checks is skipped (`skip`, the reason) rather than merge a branch
 * the pull request may never land on; the last look before the push (`fresh.ts`) moves it first,
 * and merges the base it ends on.
 */
export async function syncBranch(
  ask: SyncBranchAsk,
): Promise<Step<{ base: string } | { skip: string }>> {
  const { target, spec } = ask;
  const stacked = taskOnto(ask.events) !== undefined && spec.base === undefined;
  const open = taskDelivery(ask.events) !== undefined;
  if (!stacked && !open) return { base: target.base };
  const gh = programPath("gh", ask.env);
  if (gh === undefined)
    return stacked
      ? {
          problem: {
            cause: "gh-missing",
            reason:
              "the task is on top of another task, and the GitHub CLI (gh) is not on the PATH of the commands the runtime runs, so whether the parent's pull request is open cannot be read",
          },
        }
      : { base: target.base };
  const acting = await actingIdentity({
    as: spec.as,
    identities: ask.identities,
    target,
  });
  if (stopped(acting)) return acting;
  const run = toolRunner(
    { ...ask.env, ...acting.env },
    PROGRAM_TIMEOUT_MS,
    acting.secrets,
  );
  let base = target.base;
  if (stacked) {
    const planned = await planStack({
      events: ask.events,
      logOf: ask.logOf,
      gh,
      target,
      run,
    });
    if (stopped(planned)) return planned;
    base = stackBase(target, planned.plan);
  }
  if (!open) return { base };
  const found = await findPullRequest(gh, { ...target, base }, run);
  if (stopped(found)) return found;
  const has = found.found?.base;
  if (has === undefined || has === base) return { base };
  // Which of the two it lands on is known only once the forge is asked to move it, which the
  // last look before the push does: merging either now could bring in a branch it never lands on.
  return {
    skip: `the pull request is on ${has} and the delivery asks for ${base}; the last look before the push moves it and merges the base it ends on`,
  };
}
