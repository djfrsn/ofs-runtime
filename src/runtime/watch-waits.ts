/**
 * Why a `watch` counts nothing now (docs/improve.md, "Loops that start tasks"): its scorer is not validated. Apart
 * from what finds the items (`watch-items.ts`), because the listing of a factory's automations says
 * it too, and must reach nothing that writes a request.
 */
import type { FactoryPaths } from "../exec/home.js";
import type { Store } from "../exec/store.js";
import type { Watch } from "../load/rules/watch.js";
import { findScorer } from "../measure/scorers.js";
import { standingOf, talliesOf } from "../measure/standing.js";
import type { EffectiveFactory } from "../model/types.js";

/** The factory as its files are now, and where its agreement records are. */
export interface WatchedFactory {
  effective: EffectiveFactory;
  paths: FactoryPaths;
  /** Its log, which says the model of the scorer's newest verdict; undefined when it never ran. */
  store: Store | undefined;
}

/** Why the watch counts nothing now, whatever was graded; undefined when it counts. */
export function watchWaits(
  { effective, paths, store }: WatchedFactory,
  watch: Watch,
): string | undefined {
  if (watch.grades === undefined) return undefined;
  const scorer = findScorer(effective, watch.grades);
  const tally =
    store === undefined ? undefined : talliesOf(store).get(scorer.slug);
  const { validation } = standingOf(paths, scorer, tally);
  return validation.validated
    ? undefined
    : `the scorer ${watch.grades} is not validated: ${validation.reason}`;
}
