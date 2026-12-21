/**
 * The long-running runtime process (`ofs start`): for every registered factory it picks up
 * queued tasks, tasks whose gate was answered, and tasks left running by a process that died,
 * and runs them within the machine's parallel limit. One such process per `$OFS_HOME` (a lock
 * with a heartbeat in `runtime.db`).
 */
import { TaskBusyError } from "../exec/errors.js";
import type { RunOutcome } from "../exec/executor.js";
import {
  FactoryChangedError,
  StaleBuildError,
} from "../exec/factory-digest.js";
import type { FinallyStep } from "../exec/finally-steps.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../exec/store.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { readFinallySteps } from "./finally.js";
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

/**
 * Tasks a runtime process should run now, in creation order: queued, answered and interrupted
 * ones, those whose waiting command stage is due (`x-ofs.run.retry`), and finished ones whose
 * `x-ofs.finally` steps a dead process left unfinished. A task waiting for a due time that has
 * not come is not one: `runnable` says so, and the loop looks again at the next poll.
 */
function runnableTasks(store: Store, steps: readonly FinallyStep[]) {
  return store
    .listTasks()
    .filter((t) => runnable(store, t.id, steps) && !leased(store, t.id));
}

const describeTask = (entry: RegisteredFactory, task: TaskRecord) =>
  `${entry.name} ${task.id}`;

/**
 * The factories `ofs start` cannot use now (files that do not validate, a store that does not
 * open). Each is left alone for `delayMs` and then looked at again: a factory's files are read at
 * every run, so a file caught half-way through an edit must not stop the factory for good. The
 * reason is logged once, and again only when it changes.
 */
function brokenFactories(log: (line: string) => void, delayMs: number) {
  const known = new Map<string, { until: number; said: string }>();
  return {
    skip(entry: RegisteredFactory, said: string): void {
      if (known.get(entry.id)?.said !== said)
        log(`skipping factory ${entry.name} (${entry.id}): ${said}`);
      known.set(entry.id, { until: Date.now() + delayMs, said });
    },
    skipped: (entry: RegisteredFactory): boolean =>
      (known.get(entry.id)?.until ?? 0) > Date.now(),
  };
}

export async function runStartLoop(
  runtime: Runtime,
  options: StartLoopOptions = {},
): Promise<StartLoopResult> {
  const log = options.log ?? (() => undefined);
  const lock = runtime.machine.acquireRuntimeLock();
  if (!lock.held) throw new RuntimeBusyError(lock.holder?.pid ?? 0);
  const inFlight = new Map<string, Promise<void>>();
  const blockedUntil = new Map<string, number>();
  const result: StartLoopResult = { runs: 0, errors: 0 };
  const retryDelayMs = options.retryDelayMs ?? 60_000;
  let wake: (() => void) | undefined;

  const broken = brokenFactories(
    log,
    options.drain ? Number.POSITIVE_INFINITY : retryDelayMs,
  );

  /** Logs why a run stopped; a factory that cannot be used and a failed task both wait before they are looked at again. */
  const reportFailure = (
    entry: RegisteredFactory,
    task: TaskRecord,
    key: string,
    error: unknown,
  ) => {
    if (error instanceof TaskBusyError) {
      log(`${describeTask(entry, task)} is run by another process`);
    } else if (error instanceof FactoryChangedError) {
      // Not an error of the run: the task waits for a person (decision 257). It is
      // looked at again after the delay, when it may have been accepted.
      blockedUntil.set(
        key,
        options.drain ? Number.POSITIVE_INFINITY : Date.now() + retryDelayMs,
      );
      log(error.message);
    } else if (error instanceof StaleBuildError) {
      // The files changed between the build and the run (decision 260): nothing was
      // logged, and the next poll runs the task on a build of the files as they are now.
      log(error.message);
    } else if (error instanceof FactoryNotRunnableError) {
      // The list holds the errors that stop the factory and the warnings found with them, so each line says which it is.
      broken.skip(
        entry,
        `${error.message}${error.diagnostics.map((d) => `\n  ${d.severity} ${d.code} ${d.message}`).join("")}`,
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
        // A build of the files as they are now; a task still running on an older one keeps it.
        // Read from the task's own source: a branch task stays on its commit (D-ref-2).
        const use = await runtime.use(entry, task.id);
        let outcome: RunOutcome;
        try {
          outcome = await use.build.executor.run(task.id);
        } finally {
          await use.done();
        }
        // A finished task was run for the steps its end owed: once per process is enough.
        if (TERMINAL_STATUSES.includes(task.status))
          blockedUntil.set(key, Number.POSITIVE_INFINITY);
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
      broken.skip(
        entry,
        error instanceof Error ? error.message : String(error),
      );
      return 0;
    }
    const share =
      config.limits.factories[entry.id] ?? config.limits.factories[entry.name];
    let pending = 0;
    for (const task of runnableTasks(store, readFinallySteps(entry.path))) {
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
        if (broken.skipped(entry)) continue;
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
