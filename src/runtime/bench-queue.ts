/**
 * Queues, hurries and cancels a benchmark run (`ofs bench`). A run costs hours of agent time, so
 * each is a person's alone: like the functions of `human.ts`, they refuse inside an agent session,
 * and only the CLI and the acting folder of the control room's server import this module. No
 * delegate, automation or MCP tool has a way to it.
 *
 * Nothing here runs a trial. The run is written down with its whole plan, and `ofs start` follows
 * it (`bench-runner.ts`).
 */
import type { Actor } from "../exec/actor.js";
import type { BenchPlan } from "../exec/events/benchmark.js";
import { newEvent, type PayloadMap } from "../exec/events.js";
import { shortId } from "../exec/ids.js";
import type { Store } from "../exec/store.js";
import { taskNameProblem } from "../exec/task-name.js";
import { tasksOfRun } from "../measure/bench-plan.js";
import {
  hasEnded,
  readBenchRun,
  type BenchRunState,
} from "../measure/bench-run.js";
import { LEAST_TRIALS } from "../measure/comparison.js";
import { BenchWork } from "../measure/bench-work.js";
import { openBenchStore } from "../measure/paths.js";
import { MeasureError } from "../measure/scorers.js";
import type { RegisteredFactory } from "../registry/config.js";
import { worktreeRecord } from "../registry/worktree-state.js";
import { findBenchRun, type BenchRunDetail } from "./bench-read.js";
import { planSource } from "./bench-source.js";
import { assertHuman } from "./human.js";
import { LookupError } from "./records.js";
import { FactoryNotRunnableError, type Runtime } from "./runtime.js";

/** What a person asks for; what is left out is the whole suite, three trials and the present commit. */
export interface BenchAsk {
  /** Suite slug or name. */
  suite: string;
  name?: string | undefined;
  configurations?: string[] | undefined;
  tasks?: string[] | undefined;
  trials?: number | undefined;
  /** The branch whose head the factory is read from. */
  branch?: string | undefined;
  /** Its trials go ahead of the tasks that wait. */
  now?: boolean | undefined;
  /**
   * The run is one half of a comparison of two factories, which compares no configurations: any of
   * them may have tried the tasks out.
   */
  halfOfTwo?: boolean | undefined;
}

/** The commit a run of the factory as it is now is read from. */
async function presentCommit(
  runtime: Runtime,
  entry: RegisteredFactory,
): Promise<BenchPlan["factory"]> {
  if (entry.source !== undefined)
    return branchHead(runtime, entry, entry.source.branch);
  const { commit, checkedOut, dirty } = await worktreeRecord(entry.path);
  if (commit === undefined)
    throw new MeasureError(
      `a benchmark run is of one commit of the factory, and the folder of ${entry.name} is in no git repository with a commit`,
    );
  if (dirty === true)
    throw new MeasureError(
      `the folder of ${entry.name} has changes that are in no commit, and a benchmark run is of one commit: commit them, or name a branch`,
    );
  return checkedOut === undefined ? { commit } : { commit, branch: checkedOut };
}

async function branchHead(
  runtime: Runtime,
  entry: RegisteredFactory,
  branch: string,
): Promise<BenchPlan["factory"]> {
  const read = await runtime.source({ ...entry, source: { branch } });
  const { commit } = read.record;
  if (commit === undefined)
    throw new MeasureError(`branch ${branch} names no commit`);
  return { commit, branch };
}

/** The head of a branch the person named, with a refusal that speaks of that and not of the config. */
async function namedBranch(
  runtime: Runtime,
  entry: RegisteredFactory,
  branch: string,
): Promise<BenchPlan["factory"]> {
  try {
    return await branchHead(runtime, entry, branch);
  } catch (error) {
    if (!(error instanceof FactoryNotRunnableError)) throw error;
    throw new MeasureError(
      `factory ${entry.name} cannot be read from branch ${branch}: its repository has no such branch, or the branch could not be fetched`,
    );
  }
}

/** Works out the plan and checks all of it: the size, the suite and the factory at its commit. Writes nothing. */
export async function planBenchRun(
  runtime: Runtime,
  entry: RegisteredFactory,
  ask: BenchAsk,
): Promise<BenchPlan> {
  assertHuman(runtime, "start a benchmark run");
  const factory =
    ask.branch === undefined
      ? await presentCommit(runtime, entry)
      : await namedBranch(runtime, entry, ask.branch);
  const { effective } = await runtime.prepare(
    entry,
    await planSource(runtime, entry, factory),
  );
  const store = benchStoreOf(runtime, entry);
  try {
    const work = new BenchWork({
      factory: effective,
      suite: ask.suite,
      store,
      runId: shortId("b"),
      checkouts: {},
      driverFor: () => {
        throw new Error("a plan starts no agent");
      },
      ...(ask.configurations && { configurations: ask.configurations }),
      ...(ask.tasks && { tasks: ask.tasks }),
    });
    const { suite, configurations, tasks } = work;
    const trials = ask.trials ?? LEAST_TRIALS;
    const size = {
      configurations: [...configurations],
      tasks: [...tasks],
      trials,
    };
    const name = ask.name?.trim() || suite.name;
    const problem = taskNameProblem(name);
    if (problem !== undefined)
      throw new MeasureError(`the name of the run cannot be used: ${problem}`);
    return {
      name,
      suite: { slug: suite.slug, name: suite.name, version: suite.version },
      factory,
      ...size,
      ...tasksOfRun(store, size, {
        versions: work.versions(),
        compared: ask.halfOfTwo === true ? [] : size.configurations,
      }),
    };
  } finally {
    store.close();
  }
}

const benchStoreOf = (runtime: Runtime, entry: RegisteredFactory): Store =>
  openBenchStore(
    { name: entry.name, root: entry.path },
    { env: runtime.env, now: runtime.store(entry).now },
  );

/** Writes the events under the run's id; `check` reads the run in the same step. */
function record(
  runtime: Runtime,
  entry: RegisteredFactory,
  runId: string,
  eventsFor: (run: BenchRunState | undefined) => ReturnType<typeof newEvent>[],
): void {
  const store = benchStoreOf(runtime, entry);
  try {
    store.transaction(() =>
      store.append(runId, eventsFor(readBenchRun(store, runId)), { runId }),
    );
  } finally {
    store.close();
  }
}

/** Queues the run a person asks for and gives it with its estimate. */
export async function queueBenchRun(
  runtime: Runtime,
  entry: RegisteredFactory,
  ask: BenchAsk,
  actor?: Actor,
): Promise<BenchRunDetail> {
  const plan = await planBenchRun(runtime, entry, ask);
  return queuePlan(runtime, entry, plan, { now: ask.now, actor });
}

/** Queues a plan `planBenchRun` made. */
export function queuePlan(
  runtime: Runtime,
  entry: RegisteredFactory,
  plan: BenchPlan,
  { now, actor }: { now?: boolean | undefined; actor?: Actor | undefined },
): BenchRunDetail {
  assertHuman(runtime, "start a benchmark run");
  const runId = shortId("b");
  const by: { actor?: Actor } = actor === undefined ? {} : { actor };
  const queued: PayloadMap["bench.run.queued"] = { ...plan, ...by };
  record(runtime, entry, runId, (taken) => {
    if (taken !== undefined) throw new Error(`run id ${runId} is taken`);
    const first = newEvent("bench.run.queued", queued);
    return now === true ? [first, newEvent("bench.run.hurried", by)] : [first];
  });
  return findBenchRun([entry], runtime.env, runId);
}

/** The run, when something can still be asked of it. */
function goingOn(run: BenchRunState | undefined, runId: string): BenchRunState {
  if (run === undefined)
    throw new LookupError(`no queued benchmark run ${runId}`);
  if (hasEnded(run))
    throw new LookupError(
      `benchmark run ${runId} is over: it ${run.status === "cancelled" ? "was cancelled" : run.status}`,
    );
  return run;
}

/** Puts the trials of a queued or running run ahead of the tasks that wait. */
export function hurryBenchRun(
  runtime: Runtime,
  runId: string,
  actor?: Actor,
): BenchRunDetail {
  assertHuman(runtime, "put a benchmark run first");
  const { entry } = findBenchRun(runtime.factories(), runtime.env, runId);
  record(runtime, entry, runId, (found) => {
    const run = goingOn(found, runId);
    if (run.status === "cancelling")
      throw new LookupError(`benchmark run ${runId} is being cancelled`);
    return run.now
      ? []
      : [newEvent("bench.run.hurried", actor === undefined ? {} : { actor })];
  });
  return findBenchRun([entry], runtime.env, runId);
}

/**
 * Cancels a run: no further trial starts, the ones that run finish, and the runner writes the
 * report. A run without a trial has nothing to finish and is over at once.
 */
export function cancelBenchRun(
  runtime: Runtime,
  runId: string,
  actor?: Actor,
): BenchRunDetail {
  assertHuman(runtime, "cancel a benchmark run");
  const { entry } = findBenchRun(runtime.factories(), runtime.env, runId);
  record(runtime, entry, runId, (found) => {
    const run = goingOn(found, runId);
    if (run.status === "cancelling") return [];
    const cancelled = newEvent(
      "bench.run.cancelled",
      actor === undefined ? {} : { actor },
    );
    if (run.attempts.length > 0) return [cancelled];
    const reason = "cancelled before its first trial";
    return [
      cancelled,
      newEvent("bench.run.ended", { state: "cancelled", reason }),
    ];
  });
  return findBenchRun([entry], runtime.env, runId);
}
