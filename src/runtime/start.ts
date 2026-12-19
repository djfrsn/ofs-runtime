/**
 * The long-running runtime process (`ofs start`): for every registered factory it picks up
 * queued tasks, tasks whose gate was answered, and tasks left running by a process that died,
 * and runs them within the machine's parallel limit. One such process per `$OFS_HOME` (a lock
 * with a heartbeat in `runtime.db`).
 */
import { TaskBusyError } from "../exec/errors.js";
import type { Store, TaskRecord } from "../exec/store.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { slotRequest } from "./machine.js";
import { FactoryNotRunnableError, type Runtime } from "./runtime.js";
import { runnable } from "./run.js";
import { sleep } from "./sleep.js";

export class RuntimeBusyError extends Error {
  readonly pid: number;

  constructor(pid: number) {
    super(`another runtime process (pid ${pid}) is running on this OFS_HOME`);
    this.pid = pid;
  }
}

export interface StartLoopOptions {
  /** Exit when nothing is runnable and nothing runs. */
  drain?: boolean;
  /** One line per thing that happens (a task picked up, finished, failed, skipped). */
  log?: (line: string) => void;
  signal?: AbortSignal;
  /** After a run error, wait this long before trying the task again. Default 60 s. With `drain`, never. */
  retryDelayMs?: number;
}

export interface StartLoopResult {
  /** Runs started by this process. */
  runs: number;
  /** Runs that ended with an error (the task stays where it was). */
  errors: number;
}

/** The lease of a task that a live runner holds. */
function leased(store: Store, taskId: string): boolean {
  const lease = store.leaseOwner(taskId);
  return lease !== undefined && lease.expiresAt > store.now();
}

/** Tasks a runtime process should run now, in creation order. */
function runnableTasks(store: Store): TaskRecord[] {
  return store
    .listTasks()
    .filter(
      (t) =>
        (t.status === "queued" ||
          t.status === "running" ||
          t.status === "waiting_gate") &&
        runnable(store, t.id) &&
        !leased(store, t.id),
    );
}

const describeTask = (entry: RegisteredFactory, task: TaskRecord) =>
  `${entry.name} ${task.id}`;

export async function runStartLoop(
  runtime: Runtime,
  options: StartLoopOptions = {},
): Promise<StartLoopResult> {
  const log = options.log ?? (() => undefined);
  const lock = runtime.machine.acquireRuntimeLock();
  if (!lock.held) throw new RuntimeBusyError(lock.holder?.pid ?? 0);
  const inFlight = new Map<string, Promise<void>>();
  const blockedUntil = new Map<string, number>();
  const brokenFactories = new Set<string>();
  const result: StartLoopResult = { runs: 0, errors: 0 };
  const retryDelayMs = options.retryDelayMs ?? 60_000;
  let wake: (() => void) | undefined;

  /** Logs why a run stopped; a broken factory is skipped from now on, a failed task waits before it is retried. */
  const reportFailure = (
    entry: RegisteredFactory,
    task: TaskRecord,
    key: string,
    error: unknown,
  ) => {
    if (error instanceof TaskBusyError) {
      log(`${describeTask(entry, task)} is run by another process`);
    } else if (error instanceof FactoryNotRunnableError) {
      brokenFactories.add(entry.id);
      // The list holds the errors that stop the factory and the warnings found with them, so each line says which it is.
      log(
        `skipping factory ${entry.name} (${entry.id}): ${error.message}${error.diagnostics.map((d) => `\n  ${d.severity} ${d.code} ${d.message}`).join("")}`,
      );
    } else {
      result.errors += 1;
      blockedUntil.set(
        key,
        options.drain ? Number.POSITIVE_INFINITY : Date.now() + retryDelayMs,
      );
      log(
        `${describeTask(entry, task)} stopped with an error: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };

  const launch = (
    entry: RegisteredFactory,
    task: TaskRecord,
    release: () => void,
  ) => {
    const key = `${entry.id}/${task.id}`;
    result.runs += 1;
    log(`running ${describeTask(entry, task)} (${task.status})`);
    const run = (async () => {
      try {
        const prepared = await runtime.prepare(entry);
        const outcome = await prepared.executor.run(task.id);
        const gate = outcome.openGates[0];
        log(
          `${describeTask(entry, task)} ${outcome.status}${outcome.failureReason ? `: ${outcome.failureReason}` : ""}${gate ? ` at gate ${gate.gate} (${gate.id})` : ""}`,
        );
      } catch (error) {
        reportFailure(entry, task, key, error);
      } finally {
        release();
        inFlight.delete(key);
        // Close the factory's agents when none of its tasks runs any more.
        if (![...inFlight.keys()].some((k) => k.startsWith(`${entry.id}/`)))
          await runtime.release(entry).catch(() => undefined);
        wake?.();
      }
    })();
    inFlight.set(key, run);
  };

  /** Starts each runnable task of the factory that gets a slot. Returns how many still wait for one. */
  const scheduleFactory = (
    config: MachineConfig,
    entry: RegisteredFactory,
  ): number => {
    let store: Store;
    try {
      store = runtime.store(entry);
    } catch (error) {
      brokenFactories.add(entry.id);
      log(
        `skipping factory ${entry.name} (${entry.id}): ${error instanceof Error ? error.message : String(error)}`,
      );
      return 0;
    }
    const share =
      config.limits.factories[entry.id] ?? config.limits.factories[entry.name];
    let pending = 0;
    for (const task of runnableTasks(store)) {
      const key = `${entry.id}/${task.id}`;
      if (inFlight.has(key) || (blockedUntil.get(key) ?? 0) > Date.now())
        continue;
      pending += 1;
      const slot = runtime.machine.tryAcquireSlot(
        slotRequest(entry.id, task.id, config.limits.parallelRuns, share),
      );
      if (!slot) continue;
      pending -= 1;
      launch(entry, task, () => slot.release());
    }
    return pending;
  };

  try {
    while (!options.signal?.aborted) {
      const config = runtime.config();
      let pending = 0;
      for (const entry of config.factories) {
        if (brokenFactories.has(entry.id)) continue;
        pending += scheduleFactory(config, entry);
      }
      if (options.drain && inFlight.size === 0 && pending === 0) break;
      const pause = sleep(runtime.pollMs, options.signal);
      wake = pause.wake;
      await pause.done;
    }
    await Promise.allSettled(inFlight.values());
  } finally {
    lock.held.release();
  }
  return result;
}
