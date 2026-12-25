/**
 * The `x-ofs.finally` steps of the factory a task runs under, read from the task's copy of it and
 * run for a task that is at an end whose steps are not all in the log (docs/execution.md).
 *
 * `ofs start` needs the steps of every finished task it has not looked at yet, and `ofs cancel`
 * needs them without a runner: neither builds the factory for it, which would start its agents.
 */
import type { CommandEnvRule } from "../exec/command-env.js";
import {
  factoryCopy,
  FactoryCopyError,
  taskFactory,
} from "../exec/factory-copy.js";
import { factoryState } from "../exec/factory-digest.js";
import { onKeptFolder } from "../exec/factory-folder.js";
import { runFinallySteps, type FinallyRunResult } from "../exec/finally-run.js";
import {
  finallySteps,
  finallyStepsOf,
  type FinallyStep,
} from "../exec/finally-steps.js";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { RecentMap } from "./recent-map.js";

/** The steps of the copies read last, by digest: a copy never changes. */
const read = new RecentMap<string, FinallyStep[]>(64);

/**
 * The steps the task's end may owe: those of the factory it ran under. None without a copy this
 * version can read; what the log says was still owed is then what is left (`endOwes`).
 */
export function taskFinallySteps(store: Store, taskId: string): FinallyStep[] {
  const { digest } = factoryState(store, taskId);
  if (digest === undefined) return [];
  const known = read.get(digest);
  if (known !== undefined) return known;
  const blueprint = factoryCopy(store, digest)?.blueprint;
  if (blueprint === undefined) return [];
  const steps = finallyStepsOf(blueprint.ext);
  read.set(digest, steps);
  return steps;
}

export interface FinallyForOptions {
  /** The machine's rule for the environment of commands the runtime runs (docs/config.md). */
  commands: CommandEnvRule;
  /** Called before each step runs, so a command can print it. */
  onStep?: (step: FinallyStep) => void;
}

/**
 * Runs the steps the task's end still owes, in this process. Does nothing when its factory declares
 * none, when the log already accounts for every step of that end, or when there is no copy of the
 * factory to read them from.
 */
export async function runFinallyForTask(
  entry: RegisteredFactory,
  store: Store,
  taskId: string,
  options: FinallyForOptions,
): Promise<FinallyRunResult> {
  if (taskFinallySteps(store, taskId).length === 0)
    return { ran: [], dangling: [] };
  let steps: FinallyStep[];
  try {
    const { factory } = taskFactory(store, taskId, entry.path);
    steps = finallySteps(onKeptFolder(store, factory));
  } catch (error) {
    // The kept files are gone: the task is cancelled all the same.
    if (error instanceof FactoryCopyError) return { ran: [], dangling: [] };
    throw error;
  }
  return runFinallySteps({ store, taskId, steps, ...options });
}
