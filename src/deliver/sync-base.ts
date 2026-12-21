/**
 * The branch a target sync merges (`x-ofs.deliver.sync`, docs/delivery.md): the one the delivery
 * asks the pull request to be opened or updated against, by the delivery's own rule. A task on
 * top of another task targets its parent's branch while the parent's pull request is open, and the
 * remote's default branch once it is not (`planStack`, `stackBase`); so a stacked task is synced
 * with what it will land on, as any other task is. The base an open pull request has now is not
 * read: the update after the push gives it the delivery's base (decision 316), and the sync looks
 * at that one.
 */
import type { OfsEvent } from "../exec/events.js";
import type { Identities } from "../identity/tokens.js";
import { actingIdentity } from "./identity.js";
import { PROGRAM_TIMEOUT_MS, programPath } from "./programs.js";
import type { DeliverSpec } from "./settings.js";
import { planStack, stackBase } from "./stack.js";
import { taskOnto } from "./state.js";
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
 * request is open (read with `gh`, as the identity the delivery acts as).
 */
export async function syncBranch(
  ask: SyncBranchAsk,
): Promise<Step<{ base: string }>> {
  const { target, spec } = ask;
  if (taskOnto(ask.events) === undefined || spec.base !== undefined)
    return { base: target.base };
  const gh = programPath("gh", ask.env);
  if (gh === undefined)
    return {
      problem: {
        cause: "gh-missing",
        reason:
          "the task is on top of another task, and the GitHub CLI (gh) is not on the PATH of the commands the runtime runs, so whether the parent's pull request is open cannot be read",
      },
    };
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
  const planned = await planStack({
    events: ask.events,
    logOf: ask.logOf,
    gh,
    target,
    run,
  });
  if (stopped(planned)) return planned;
  return { base: stackBase(target, planned.plan) };
}
