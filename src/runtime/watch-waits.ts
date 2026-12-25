/**
 * Why a `watch` counts nothing now (docs/improve.md, "Loops that start tasks"): its scorer is not validated. Apart
 * from what reads the log (`watch-items.ts`), because the listing of a factory's automations says
 * it too, and must reach nothing that writes a request.
 */
import type { FactoryPaths } from "../exec/home.js";
import type { Watch } from "../load/rules/watch.js";
import { scorerValidation } from "../measure/agreement.js";
import { findScorer } from "../measure/scorers.js";
import type { EffectiveFactory } from "../model/types.js";

/** The factory as its files are now, and where its agreement records are. */
export interface WatchedFactory {
  effective: EffectiveFactory;
  paths: FactoryPaths;
}

/** Why the watch counts nothing now, whatever the log holds; undefined when it counts. */
export function watchWaits(
  { effective, paths }: WatchedFactory,
  watch: Watch,
): string | undefined {
  if (watch.grades === undefined) return undefined;
  const status = scorerValidation(paths, findScorer(effective, watch.grades));
  return status.validated
    ? undefined
    : `the scorer ${watch.grades} is not validated: ${status.reason}`;
}
