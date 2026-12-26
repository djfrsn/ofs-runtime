import { join, relative, sep } from "node:path";
import type { EffectiveFactory } from "../model/types.js";
import { factoryPaths, type FactoryPaths } from "../exec/home.js";
import { areaPaths, Store, type StoreOptions } from "../exec/store.js";

/**
 * Where measurements live, under the factory's state directory:
 *
 *   factories/<id>/scorers/<slug>/agreement.json   human-label agreement of a scorer
 *   factories/<id>/scorers/<slug>/labels.json      a person's labels, given one at a time
 *   factories/<id>/bench/state.db                   benchmark trials (a store of their own)
 *   factories/<id>/bench/trials/<run-id>/trial-<n>  the two copies of a trial (removed after it)
 *   factories/<id>/bench/runs/<run-id>/report.json  a benchmark run's report (and report.md)
 *   factories/<id>/bench/runs/<run-id>/trials/trial-<n>/  what each trial keeps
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

/**
 * Where a trial works. Not among the workspaces of the store's tasks: the permission policy lets an
 * agent read those of other tasks, and one trial must not read another's.
 */
export function trialDir(
  bench: FactoryPaths,
  runId: string,
  index: number,
): string {
  return join(
    trialsFolder(bench),
    safe(runId, "benchmark run id", RUN_ID),
    trialName(index),
  );
}

/** The folder of the copy that `cwd`, a folder in it, belongs to; `trials` holds every run's trials. */
export function trialCopyOf(trials: string, cwd: string): string {
  const [run = "", trial = "", copy = ""] = relative(trials, cwd).split(sep);
  return run === ".." || copy === "" ? cwd : join(trials, run, trial, copy);
}

/** The folder of the trials' copies, of every run. */
export const trialsFolder = (bench: FactoryPaths): string =>
  join(bench.dir, "trials");

/** What the files of the `index`th trial of a run are kept under, in the run's folder. */
export const trialFolder = (index: number): string =>
  `trials/${trialName(index)}`;

const trialName = (index: number): string => `trial-${index}`;

export function isBenchRunId(value: string): boolean {
  return RUN_ID.test(value);
}

/** The folder of a factory's benchmark store, from the paths of its own store. */
export const benchFolderOf = (paths: FactoryPaths): string =>
  areaPaths(paths, BENCH_AREA).dir;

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
