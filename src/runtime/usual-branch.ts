/**
 * The branches of a factory's repositories as a reader shows them: the one a task starts from when
 * nobody names one, and the checkouts to look for others in.
 */
import { declaredBase } from "../deliver/declared-base.js";
import type { EffectiveFactory } from "../model/types.js";
import type { MachineConfig } from "../registry/config.js";
import { oneDefaultBranch } from "../registry/new-branch.js";
import { findCheckout } from "../registry/registry.js";

/** The checkout of each repository of the factory; undefined for one this machine has none of. */
export const checkoutsFor = (
  { repositories }: Pick<EffectiveFactory, "repositories">,
  config: MachineConfig,
): (string | undefined)[] =>
  repositories
    .filter((repo) => !repo.deferred)
    .map((repo) => findCheckout(config, repo));

/** The default branch of these checkouts; undefined when one is missing or they do not agree. */
async function defaultOfAll(
  checkouts: readonly (string | undefined)[],
): Promise<string | undefined> {
  const there = checkouts.filter((checkout) => checkout !== undefined);
  return there.length < checkouts.length ? undefined : oneDefaultBranch(there);
}

/**
 * The branch a task of the factory starts from when none is named: the one its stages declare, else
 * the default branch of its checkouts. Undefined when they do not say one.
 */
export async function usualBranch(
  effective: EffectiveFactory,
  config: MachineConfig,
): Promise<string | undefined> {
  const checkouts = checkoutsFor(effective, config);
  if (checkouts.length === 0) return undefined;
  return declaredBase(effective.blueprint?.root) ?? defaultOfAll(checkouts);
}
