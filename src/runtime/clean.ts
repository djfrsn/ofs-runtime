/**
 * `ofs clean`: removes the git worktrees of finished tasks (completed, failed, cancelled), and
 * with the last worktree of a task its scratch folder. The task branches, the state store and the
 * event log stay; a running or waiting task is never touched.
 */
import { taskWorkspacePath } from "../exec/home.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import {
  loggedWorktrees,
  removeTaskWorktrees,
  type RemovedWorktree,
} from "../registry/task-worktrees.js";
import {
  allStores,
  LookupError,
  locateTask,
  taskSummary,
  type TaskSummary,
} from "./records.js";
import type { Runtime } from "./runtime.js";
import { removeScratch, type RemovedScratch } from "./scratch.js";

export interface CleanedTask {
  task: TaskSummary;
  worktrees: RemovedWorktree[];
  /** The task's scratch folder; absent when there was none, and while a worktree is still there. */
  scratch?: RemovedScratch;
}

/** Removes a finished task's worktrees and, when none is left, its scratch folder. */
async function cleanTask(
  entry: RegisteredFactory,
  store: Store,
  task: TaskRecord,
  force: { force?: true },
): Promise<CleanedTask> {
  const worktrees = await removeTaskWorktrees(
    taskWorkspacePath(store.paths, task.id),
    { ...force, ...loggedWorktrees(store, task.id) },
  );
  const cleaned: CleanedTask = {
    task: taskSummary(entry, task, store),
    worktrees,
  };
  if (worktrees.some((w) => w.result === "kept" || w.result === "failed"))
    return cleaned;
  const scratch = await removeScratch(store, task.id);
  if (scratch !== undefined) cleaned.scratch = scratch;
  return cleaned;
}

/** Removes the worktrees of one finished task, or of every finished task (`finished`). */
export async function cleanTasks(
  runtime: Runtime,
  options: { taskId?: string; finished?: boolean; force?: boolean },
): Promise<CleanedTask[]> {
  if ((options.taskId === undefined) === (options.finished !== true)) {
    throw new LookupError(
      "name a task, or pass --finished for every finished task",
    );
  }
  const force: { force?: true } = options.force === true ? { force: true } : {};
  if (options.taskId !== undefined) {
    const { entry, store, task } = locateTask(runtime, options.taskId);
    if (!TERMINAL_STATUSES.includes(task.status)) {
      throw new LookupError(
        `task ${task.id} is ${task.status}; only completed, failed and cancelled tasks are cleaned`,
      );
    }
    return [await cleanTask(entry, store, task, force)];
  }
  const out: CleanedTask[] = [];
  for (const { entry, store } of allStores(runtime)) {
    for (const task of store.listTasks()) {
      if (!TERMINAL_STATUSES.includes(task.status)) continue;
      const cleaned = await cleanTask(entry, store, task, force);
      if (
        cleaned.scratch !== undefined ||
        cleaned.worktrees.some((w) => w.result !== "absent")
      )
        out.push(cleaned);
    }
  }
  return out;
}
