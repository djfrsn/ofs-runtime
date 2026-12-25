/**
 * Makes benchmark tasks from finished tasks and checks them (`ofs bench candidate`, `ofs bench
 * check`). An agent may do both: neither decides that a task is good. What a person alone decides is
 * in `bench-decide.ts`.
 *
 * Both read and write the factory's own folder as it is now, whatever branch its tasks read it from:
 * a candidate is a change of the factory's files that a person looks at and commits.
 */
import type { TaskCheck } from "../exec/events/benchmark.js";
import { candidateOf } from "../measure/candidate.js";
import { writeCandidate } from "../measure/candidate-write.js";
import { openBenchStore } from "../measure/paths.js";
import { MeasureError } from "../measure/scorers.js";
import { loadSuite, taskOf } from "../measure/suite.js";
import {
  examRuns,
  namesFor,
  runTaskCheck,
  type CheckContext,
  type TaskToCheck,
} from "../measure/task-check.js";
import { readerOf, readTask, type Reader } from "../measure/task-read.js";
import { taskStates } from "../measure/task-state.js";
import type { TaskCheckName, TaskState } from "../measure/task-state-types.js";
import { withVersion } from "../measure/task-version.js";
import { readExamFiles } from "../measure/trial-exam.js";
import type { RegisteredFactory } from "../registry/config.js";
import { describeError } from "../harness/errors.js";
import { folderSource } from "./bench-source.js";
import { measureFactoryOf } from "./measure.js";
import { checkedTask } from "./landed-task.js";
import type { Runtime } from "./runtime.js";

export interface MadeCandidate {
  /** Its file, from the factory's folder. */
  file: string;
  slug: string;
  names: string[];
  notes: string[];
}

/** Writes a finished task of the factory, whose change landed, into a suite as a benchmark task. */
export async function makeCandidate(
  runtime: Runtime,
  entry: RegisteredFactory,
  { task: named, suite }: { task: string; suite: string },
): Promise<MadeCandidate> {
  const source = await folderSource(runtime, entry);
  const { factory, checkouts } = await measureFactoryOf(runtime, entry, source);
  const { task, store, entry: owner } = checkedTask(runtime, named, entry);
  if (owner.id !== entry.id)
    throw new MeasureError(
      `task ${task.id} is of factory ${owner.name}, and a benchmark task is made from a task of its own factory`,
    );
  const candidate = await candidateOf({ store, task, factory, checkouts });
  const { slug, data, notes } = candidate;
  const xofs = data["x-ofs"];
  let names: string[] = [];
  const file = await writeCandidate(
    entry.path,
    suite,
    candidate,
    async (folder) => {
      const made = taskOf(slug, { file: `${slug}.yaml`, data });
      const exam = readExamFiles(folder, { ...made, examFiles: "." });
      names = await namesFor({ factory, checkouts }, made, exam);
      return names.length === 0
        ? data
        : { ...data, "x-ofs": { ...xofs, names } };
    },
  );
  return { file, slug, names, notes };
}

const BY_CODE: readonly TaskCheck[] = ["names", "exam", "faults"];

/** What a check of a suite is going to do, before it does it. */
export interface CheckPlan {
  /** Tasks with something left to check. */
  tasks: number;
  /** The most runs of the exams, each in a fresh copy. */
  runs: number;
  /** Tasks a model is going to read, and the models. */
  reads: number;
  readers: string[];
}

export interface CheckHooks {
  onPlan: (plan: CheckPlan) => void;
  onLine: (line: string) => void;
}

const isOpen = (state: TaskState, check: TaskCheckName): boolean =>
  state.checks.some(
    (c) => c.check === check && c.state !== "passed" && c.state !== "decide",
  );

/** The checks of the task that are to be made: one that passed for this version is not made again. */
const leftOf = (state: TaskState) => ({
  code: BY_CODE.filter((check) => isOpen(state, check)),
  // A list a person decided on, also against the task, is not asked for again.
  read: state.gaps === undefined,
});

/**
 * Makes the checks the tasks have not passed yet, one task after the other. A task stops at the
 * first check it fails; the others go on. Gives how each task then stands.
 */
export async function checkTasks(
  runtime: Runtime,
  entry: RegisteredFactory,
  ask: { suite: string; tasks?: readonly string[] | undefined },
  { onPlan, onLine }: CheckHooks,
): Promise<TaskState[]> {
  const source = await folderSource(runtime, entry);
  const measure = await measureFactoryOf(runtime, entry, source);
  const { factory, checkouts, judges = [], actor, commands } = measure;
  const suite = loadSuite(factory, ask.suite);
  const wanted = ask.tasks ?? suite.tasks.map(({ slug }) => slug);
  const unknown = wanted.filter(
    (slug) => !suite.tasks.some((task) => task.slug === slug),
  );
  if (unknown.length > 0)
    throw new MeasureError(
      `suite ${suite.slug} has no task ${unknown.join(", ")}`,
    );
  const tasks = suite.tasks
    .filter(({ slug }) => wanted.includes(slug))
    .map((task) =>
      withVersion(suite.slug, task, readExamFiles(suite.dir, task)),
    );
  const store = openBenchStore(
    { name: entry.name, root: entry.path },
    { env: runtime.env, now: runtime.store(entry).now },
  );
  const driver = measure.createDriver({ kind: "judge" });
  try {
    const ctx: CheckContext = { store, factory, checkouts, commands, actor };
    const reader: Reader = { driver, judges };
    const states = taskStates(store, tasks);
    onPlan(await planOf(ctx, reader, { tasks, states }));
    for (const [i, about] of tasks.entries()) {
      const state = states[i];
      if (state !== undefined)
        await checkOne(ctx, reader, { about, state }, onLine);
    }
    return taskStates(store, tasks);
  } finally {
    await driver.close();
    store.close();
  }
}

async function planOf(
  ctx: CheckContext,
  reader: Reader,
  { tasks, states }: { tasks: TaskToCheck[]; states: TaskState[] },
): Promise<CheckPlan> {
  const plan: CheckPlan = { tasks: 0, runs: 0, reads: 0, readers: [] };
  const readers = new Set<string>();
  for (const [i, about] of tasks.entries()) {
    const state = states[i];
    if (state === undefined) continue;
    const { code, read } = leftOf(state);
    if (code.length === 0 && !read) continue;
    plan.tasks += 1;
    // A task that cannot be checked at all says so in its turn, and runs nothing.
    const runs = await examRuns(ctx, about, code).catch(() => undefined);
    if (runs === undefined) continue;
    plan.runs += runs;
    if (!read) continue;
    plan.reads += 1;
    const { adapter, model } = readerOf(ctx, about.task.origin?.author, reader);
    readers.add(`${adapter}/${model}`);
  }
  plan.readers = [...readers];
  return plan;
}

async function checkOne(
  ctx: CheckContext,
  reader: Reader,
  { about, state }: { about: TaskToCheck; state: TaskState },
  onLine: (line: string) => void,
): Promise<void> {
  const { slug } = about.task;
  const { code, read } = leftOf(state);
  try {
    for (const check of code) {
      onLine(`${slug}: ${check}...`);
      const { passed, problems } = await runTaskCheck(ctx, about, check);
      for (const problem of problems) onLine(`${slug}: ${problem}`);
      if (!passed) return;
    }
    if (!read) return;
    onLine(`${slug}: a model compares the request with the exam...`);
    await readTask(ctx, about, reader);
  } catch (error) {
    // One task that cannot be checked does not keep the others from it.
    onLine(`${slug}: cannot be checked: ${describeError(error)}`);
  }
}
