/**
 * The queued benchmark runs of this machine, for whoever only looks: the command line and the
 * control room. Each factory's benchmark store is opened read-only, so nothing here writes.
 */
import { existsSync } from "node:fs";
import { estimateOf } from "../measure/bench-estimate.js";
import type { BenchEstimate } from "../measure/bench-estimate-types.js";
import {
  queuedAfter,
  readBenchRun,
  type BenchRunState,
} from "../measure/bench-run.js";
import { benchPaths, isBenchRunId } from "../measure/paths.js";
import { Store, StoreSchemaError } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { LookupError } from "./records.js";

/** The folder of a factory's benchmarks. The factory is named by its entry, wherever its files are read from. */
export const benchFolder = (entry: RegisteredFactory, env: NodeJS.ProcessEnv) =>
  benchPaths({ name: entry.name, root: entry.path }, env);

/** What `read` makes of the factory's benchmark store; undefined when there is none this version reads. */
export function withStore<T>(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  read: (store: Store) => T,
): T | undefined {
  const paths = benchFolder(entry, env);
  if (!existsSync(paths.stateDb)) return undefined;
  let store: Store;
  try {
    store = Store.openReadOnly(paths);
  } catch (error) {
    // An older store is migrated by the next runner; until then it holds no queued run.
    if (error instanceof StoreSchemaError) return undefined;
    throw error;
  }
  try {
    return store.snapshot(() => read(store));
  } finally {
    store.close();
  }
}

/** The factory's queued runs, newest first. */
export function listBenchRuns(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): BenchRunState[] {
  const runs = withStore(entry, env, (store) =>
    queuedAfter(store, 0).map(({ runId }) => readBenchRun(store, runId)),
  );
  return (runs ?? []).filter((run) => run !== undefined).toReversed();
}

/** A run with what its trials that are left will take and cost. */
export interface BenchRunDetail {
  entry: RegisteredFactory;
  run: BenchRunState;
  estimate: BenchEstimate;
}

/** The run with this id, looked up in each of `entries`. */
export function findBenchRun(
  entries: readonly RegisteredFactory[],
  env: NodeJS.ProcessEnv,
  runId: string,
): BenchRunDetail {
  if (!isBenchRunId(runId))
    throw new LookupError(`not a benchmark run id: ${runId}`);
  for (const entry of entries) {
    const found = withStore(entry, env, (store) => {
      const run = readBenchRun(store, runId);
      return run && { entry, run, estimate: estimateOf(store, run) };
    });
    if (found !== undefined) return found;
  }
  throw new LookupError(`no queued benchmark run ${runId}`);
}
