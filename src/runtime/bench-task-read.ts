/**
 * How the tasks of a benchmark suite stand on their checks (docs/measure.md, "Checking a task"), for
 * whoever only looks: the command line and the control room. Nothing here writes.
 */
import { loadSuite, type BenchSuite } from "../measure/suite.js";
import type { TaskToCheck } from "../measure/task-check.js";
import { taskStates } from "../measure/task-state.js";
import { TASK_CHECKS, type TaskState } from "../measure/task-state-types.js";
import { withVersion } from "../measure/task-version.js";
import { readExamFiles } from "../measure/trial-exam.js";
import type { EffectiveFactory } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import { describeError } from "../harness/errors.js";
import { withStore } from "./bench-read.js";

/** A task whose exam cannot be read has no version: nothing of it can be checked. */
function unreadable(slug: string, error: unknown): TaskState {
  const text = describeError(error);
  return {
    task: slug,
    version: "",
    checks: TASK_CHECKS.map((check) => ({ check, state: "open", text })),
    triedBy: [],
  };
}

/** Each task of the suite with its state, in the suite's order. */
export function suiteStates(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  suite: BenchSuite,
): TaskState[] {
  const tasks = suite.tasks.map((task): TaskToCheck | TaskState => {
    try {
      return withVersion(suite.slug, task, readExamFiles(suite.dir, task));
    } catch (error) {
      return unreadable(task.slug, error);
    }
  });
  const known = tasks.filter((task) => "exam" in task);
  const states =
    withStore(entry, env, (store) => taskStates(store, known)) ??
    taskStates(undefined, known);
  return tasks.map((task) =>
    "exam" in task
      ? (states.find((state) => state.task === task.task.slug) ??
        unreadable(task.task.slug, "its state cannot be read"))
      : task,
  );
}

export function statesOf(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
  { factory, suite: selector }: { factory: EffectiveFactory; suite: string },
) {
  const suite = loadSuite(factory, selector);
  return { suite, states: suiteStates(entry, env, suite) };
}
