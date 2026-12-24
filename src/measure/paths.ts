import { join } from "node:path";
import type { EffectiveFactory } from "../model/types.js";
import { factoryPaths, type FactoryPaths } from "../exec/home.js";
import { areaPaths, Store, type StoreOptions } from "../exec/store.js";

/**
 * Where measurements live, under the factory's state directory:
 *
 *   factories/<id>/scorers/<slug>/agreement.json   human-label agreement of a scorer
 *   factories/<id>/scorers/<slug>/labels.json      a person's labels, given one at a time
 *   factories/<id>/bench/state.db                   benchmark trials (a store of their own)
 *   factories/<id>/bench/workspaces/<task>          trial workspaces (removed after each trial)
 *   factories/<id>/bench/runs/<run-id>/report.json  a benchmark run's report (and report.md)
 */

/** The store area that holds benchmark trials. */
const BENCH_AREA = "bench";

const SLUG = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const RUN_ID = /^b-[a-z0-9]{4,16}$/;

function safe(value: string, what: string, pattern: RegExp): string {
  if (!pattern.test(value) || value.includes(".."))
    throw new Error(`invalid ${what}: ${JSON.stringify(value)}`);
  return value;
}

/** `factories/<id>/scorers/<slug>/agreement.json` of the factory's main state. */
export function agreementFile(paths: FactoryPaths, slug: string): string {
  return join(
    paths.dir,
    "scorers",
    safe(slug, "scorer slug", SLUG),
    "agreement.json",
  );
}

/** `factories/<id>/scorers/<slug>/labels.json` of the factory's main state. */
export function labelsFile(paths: FactoryPaths, slug: string): string {
  return join(
    paths.dir,
    "scorers",
    safe(slug, "scorer slug", SLUG),
    "labels.json",
  );
}

/** The paths of the benchmark area of a factory (`factories/<id>/bench`). */
export function benchPaths(
  factory: Pick<EffectiveFactory, "name" | "root">,
  env: NodeJS.ProcessEnv = process.env,
): FactoryPaths {
  return areaPaths(factoryPaths(factory, env), BENCH_AREA);
}

/** `factories/<id>/bench/runs/<run-id>`. */
export function benchRunDir(bench: FactoryPaths, runId: string): string {
  return join(bench.dir, "runs", safe(runId, "benchmark run id", RUN_ID));
}

export function isBenchRunId(value: string): boolean {
  return RUN_ID.test(value);
}

/**
 * Opens the benchmark store of a factory: a separate database under `factories/<id>/bench/`.
 * Trials are tasks there, so they never show in the factory's task list or list of gates.
 */
export function openBenchStore(
  factory: Pick<EffectiveFactory, "name" | "root">,
  options: Omit<StoreOptions, "area"> = {},
): Store {
  return Store.open(factory, { ...options, area: BENCH_AREA });
}
