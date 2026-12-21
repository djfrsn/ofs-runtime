/**
 * `ofs clean`: removes the git worktrees of finished tasks (completed, failed, cancelled). The
 * task branches, the state store and the event log stay; a running or waiting task is never
 * touched.
 */
import { taskWorkspacePath } from "../exec/home.js";
import { TERMINAL_STATUSES } from "../exec/store.js";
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

export interface CleanedTask {
  task: TaskSummary;
  worktrees: RemovedWorktree[];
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
  const force = options.force === true ? { force: true } : {};
  if (options.taskId !== undefined) {
    const { entry, store, task } = locateTask(runtime, options.taskId);
    if (!TERMINAL_STATUSES.includes(task.status)) {
      throw new LookupError(
        `task ${task.id} is ${task.status}; only completed, failed and cancelled tasks are cleaned`,
      );
    }
    return [
      {
        task: taskSummary(entry, task, store),
        worktrees: await removeTaskWorktrees(
          taskWorkspacePath(store.paths, task.id),
          { ...force, ...loggedWorktrees(store, task.id) },
        ),
      },
    ];
  }
  const out: CleanedTask[] = [];
  for (const { entry, store } of allStores(runtime)) {
    for (const task of store.listTasks()) {
      if (!TERMINAL_STATUSES.includes(task.status)) continue;
      const worktrees = await removeTaskWorktrees(
        taskWorkspacePath(store.paths, task.id),
        { ...force, ...loggedWorktrees(store, task.id) },
      );
      if (worktrees.some((w) => w.result !== "absent"))
        out.push({ task: taskSummary(entry, task, store), worktrees });
    }
  }
  return out;
}
