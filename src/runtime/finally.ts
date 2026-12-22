/**
 * The `x-ofs.finally` steps of a registered factory, read from its `factory.yaml` and run for a
 * task that is at an end whose steps are not all in the log (docs/execution.md).
 *
 * `ofs start` needs the steps of every registered factory on every poll, to see which tasks still
 * owe some, and `ofs cancel` needs them without a runtime process: both would be far too
 * expensive through `Runtime.prepare`, which validates the factory and starts its agents. The
 * steps name no shared component, so reading the `blueprint` object of the file is enough, and
 * the list it yields is the one the executor runs.
 */
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { CommandEnvRule } from "../exec/command-env.js";
import { runFinallySteps, type FinallyRunResult } from "../exec/finally-run.js";
import { finallyStepsOf, type FinallyStep } from "../exec/finally-steps.js";
import { factoryState } from "../exec/factory-digest.js";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { RecentMap } from "./recent-map.js";
import type { Runtime } from "./runtime.js";

/** factory.yaml with a `blueprint` mapping; anything else has no steps to read. */
const blueprintSchema = z.object({
  blueprint: z.record(z.string(), z.json()),
});

/**
 * The `x-ofs.finally` steps of the task's own factory (415): the registered folder, or a
 * branch task's commit, whose copy is written again from git when it is gone or lost its
 * `factory.yaml` (no git runs while the copy is whole). Undefined when that source cannot be
 * read, or a commit's copy holds a `factory.yaml` that cannot be read: that is not "no steps",
 * so the caller runs the task, and the run says why it cannot. A working tree that cannot be
 * read has no steps, as before.
 */
export async function taskFinallySteps(
  runtime: Runtime,
  entry: RegisteredFactory,
  taskId: string,
): Promise<FinallyStep[] | undefined> {
  try {
    const read = await runtime.source(entry, taskId, { withState: false });
    const steps = readFinallySteps(read.root);
    return read.key === "worktree" ? (steps ?? []) : steps;
  } catch {
    return undefined;
  }
}

/**
 * The file's steps, by factory path and modification time. A factory read from a branch has a
 * path per commit, so a long-lived runtime process keeps only the most recently read ones.
 */
const cache = new RecentMap<string, { mtimeMs: number; steps: FinallyStep[] }>(
  64,
);

/**
 * The `x-ofs.finally` steps declared in the factory at `path`: an empty list when it declares
 * none or holds something `ofs validate` refuses, undefined when its `factory.yaml` cannot be
 * read or parsed. Cached by the file's modification time, as the control room caches the
 * repositories it reads from the same file.
 */
function readFinallySteps(path: string): FinallyStep[] | undefined {
  const file = join(path, "factory.yaml");
  let mtimeMs: number;
  try {
    mtimeMs = statSync(file).mtimeMs;
  } catch {
    return undefined;
  }
  const cached = cache.get(path);
  if (cached && cached.mtimeMs === mtimeMs) return cached.steps;
  let data: unknown;
  try {
    data = parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
  const blueprint = blueprintSchema.safeParse(data);
  const steps = blueprint.success
    ? finallyStepsOf(blueprint.data.blueprint)
    : [];
  cache.set(path, { mtimeMs, steps });
  return steps;
}

/** The steps the registered folder declares now; undefined when they cannot be read. */
export function folderFinallySteps(path: string): FinallyStep[] | undefined {
  try {
    return readFinallySteps(path);
  } catch {
    return undefined;
  }
}

/**
 * Whether the factory's files, as they are now, are the ones the task ran under. The steps of an
 * end are commands of those files: under other files (changed and not accepted, or not valid)
 * they are not run, as no other command of a changed factory is (decision 257).
 */
export async function underOwnFactory(
  runtime: Runtime,
  entry: RegisteredFactory,
  store: Store,
  taskId: string,
): Promise<boolean> {
  const own = factoryState(store, taskId).digest;
  if (own === undefined) return false;
  try {
    const use = await runtime.use(entry, taskId);
    try {
      return use.build.executor.digest === own;
    } finally {
      await use.done();
    }
  } catch {
    return false;
  }
}

export interface FinallyForOptions {
  /** The machine's rule for the environment of commands the runtime runs (docs/config.md). */
  commands: CommandEnvRule;
  /** The folder the task's factory is read from (414). Default: the registered folder. */
  root?: string;
  /** Called before each step runs, so a command can print it. */
  onStep?: (step: FinallyStep) => void;
}

/**
 * Runs the steps the task's end still owes, in this process. Does nothing when the factory
 * declares none or when the log already accounts for every step of that end.
 */
export async function runFinallyForTask(
  entry: RegisteredFactory,
  store: Store,
  taskId: string,
  options: FinallyForOptions,
): Promise<FinallyRunResult> {
  const steps = readFinallySteps(options.root ?? entry.path) ?? [];
  if (steps.length === 0) return { ran: [], dangling: [] };
  const run: Parameters<typeof runFinallySteps>[0] = {
    store,
    taskId,
    steps,
    commands: options.commands,
  };
  if (options.onStep !== undefined) run.onStep = options.onStep;
  return runFinallySteps(run);
}
