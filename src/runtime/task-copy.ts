/** The factory of a task, from its own copy, for a run; a refusal is written into the task's log. */
import { newEvent } from "../exec/events.js";
import {
  FactoryCopyError,
  taskFactory,
  type TaskFactory,
} from "../exec/factory-copy.js";
import { rootRunId } from "../exec/ids.js";
import { TERMINAL_STATUSES, type Store } from "../exec/store.js";
import type { BuildPool } from "./build-pool.js";
import type {
  FactoryRuntime,
  LoadedFactory,
  TaskBuildUse,
} from "./factory-runtime.js";

/** A build of a task's factory for one run: the one `pool` has for the same copy, or a new one. */
export async function useCopy(
  pool: BuildPool<FactoryRuntime>,
  factoryId: string,
  { digest, factory }: TaskFactory,
  assemble: (read: Omit<LoadedFactory, "config">) => Promise<FactoryRuntime>,
): Promise<TaskBuildUse> {
  const key = `${factoryId}\ncopy ${digest}`;
  pool.hold(key);
  let held = true;
  const done = async () => {
    if (held) pool.drop(key);
    held = false;
  };
  try {
    const build =
      pool.get(key) ??
      pool.newest(
        key,
        assemble({ validated: factory, digest, diagnostics: [] }),
      );
    return { build: await build, done };
  } catch (error) {
    await done();
    throw error;
  }
}

/**
 * `taskFactory`, for a run of the task. `ofs start` meets a task without a usable copy again and
 * again, and nobody may read what it prints: the reason goes into the log of an unfinished task as
 * an `error` event, unless it is the last error there already.
 */
export function ownFactory(
  store: Store,
  taskId: string,
  root: string,
): TaskFactory {
  try {
    return taskFactory(store, taskId, root);
  } catch (error) {
    if (error instanceof FactoryCopyError) noteRefusal(store, taskId, error);
    throw error;
  }
}

function noteRefusal(
  store: Store,
  taskId: string,
  { message }: FactoryCopyError,
): void {
  store.transaction(() => {
    const status = store.getTask(taskId)?.status;
    if (status === undefined || TERMINAL_STATUSES.includes(status)) return;
    const last = store.eventsOf(taskId, ["error"]).at(-1);
    if (last?.payload.message === message) return;
    const during = "prepare factory";
    store.append(taskId, [newEvent("error", { during, message })], {
      runId: rootRunId(taskId),
    });
  });
}
