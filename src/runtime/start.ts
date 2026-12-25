/**
 * The long-running runner (`ofs start`): for every registered factory it picks up
 * queued tasks, tasks whose gate was answered, and tasks left running by a process that died,
 * and runs them within the machine's parallel limit. One such process per `$OFS_HOME` (a lock
 * with a heartbeat in `runtime.db`).
 */
import { RUNTIME_ACTOR } from "../exec/actor.js";
import { TaskBusyError } from "../exec/errors.js";
import type { RunOutcome } from "../exec/executor.js";
import {
  FactoryChangedError,
  StaleBuildError,
  factorySource,
  factoryState,
} from "../exec/factory-digest.js";
import { oneTryEach } from "../exec/limit-wait.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../exec/store.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { taskFinallySteps } from "./finally.js";
import { FoundWork } from "./found-work.js";
import type { StopHow } from "./machine.js";
import { RecentMap } from "./recent-map.js";
import { FactoryNotRunnableError, type Runtime } from "./runtime.js";
import { runnable } from "./run.js";
import { SettledEnds } from "./settled-ends.js";
import { sleep } from "./sleep.js";
import { SlotAsker, slotRequestOf, type WaitedSlot } from "./slots.js";
import { aborted, stepCount, watchStop } from "./stop.js";
import { PollScheduler } from "./triggers.js";

export class RuntimeBusyError extends Error {
  readonly pid: number;

  constructor(pid: number) {
    super(`another runner (pid ${pid}) is running on this OFS_HOME`);
    this.pid = pid;
  }
}

export interface StartLoopOptions {
  /** Exit when nothing is runnable and nothing runs. */
  drain?: boolean;
  /** One line per thing that happens (a task picked up, finished, failed, skipped). */
  log?: (line: string) => void;
  /** Aborted (Ctrl-C): no new step starts, and the loop ends after the running ones. */
  signal?: AbortSignal;
  /**
   * What follows the factories' logs beside the tasks: the deliveries of published events to
   * plugins (`src/plugins/pump.ts`, docs/plugins.md). The caller supplies it, so this module
   * reaches nothing of the plugin host; without one nothing is delivered.
   */
  deliveries?: (log: (line: string) => void, wake: () => void) => LogFollower;
  /** After a run error, wait this long before trying the task again. Default 60 s. With `drain`, never. */
  retryDelayMs?: number;
}

/** How long `ofs stop --now` waits for the work it stopped to end, before the process exits anyway. */
const QUIT_GRACE_MS = 5000;

export interface StartLoopResult {
  /** Runs started by this process. */
  runs: number;
  /** Runs that ended with an error (the task stays where it was). */
  errors: number;
  /** `ofs stop --now` ended the loop: work it left behind must not keep the process alive. */
  quit: boolean;
}

/** The lease of a task that a live runner holds. */
function leased(store: Store, taskId: string): boolean {
  const lease = store.leaseOwner(taskId);
  return lease !== undefined && lease.expiresAt > store.now();
}

/**
 * Tasks a runner should run now, in creation order: queued, answered and interrupted
 * ones, those whose wait for a command stage (`x-ofs.run.retry`) or a limit is over, and finished
 * ones whose `x-ofs.finally` steps a dead process left unfinished. A task waiting for a due time
 * that has not come is not one: `runnable` says so, and the loop looks again at the next poll. A
 * finished task found to owe nothing is `settled`: nothing more is read for it until that can change.
 */
async function runnableTasks(
  runtime: Runtime,
  entry: RegisteredFactory,
  store: Store,
  ends: SettledEnds,
  held: (task: TaskRecord) => boolean,
): Promise<TaskRecord[]> {
  const out: TaskRecord[] = [];
  const settled = ends.look(entry, store);
  for (const task of store.listTasks()) {
    const finished = TERMINAL_STATUSES.includes(task.status);
    if (finished && settled.has(task.id)) continue;
    if (held(task) || leased(store, task.id)) continue;
    if (!finished) {
      if (runnable(store, task.id)) out.push(task);
      continue;
    }
    // The end steps of the task's own source (415). A source that cannot be read is not
    // "nothing owed": a task that recorded a digest is run, and the run says why it cannot.
    const steps = await taskFinallySteps(runtime, entry, task.id);
    const owes =
      steps === undefined
        ? factoryState(store, task.id).digest !== undefined
        : runnable(store, task.id, steps);
    if (owes) out.push(task);
    else if (steps !== undefined) settled.add(task.id);
  }
  return out;
}

const describeTask = (entry: RegisteredFactory, task: TaskRecord) =>
  `${entry.name} ${task.id}`;

/**
 * The source of the files a task runs on, as a build key (414): the commit of a branch task,
 * else `worktree`.
 */
function sourceKeyOf(
  runtime: Runtime,
  entry: RegisteredFactory,
  taskId: string,
): string {
  const id = `${entry.id}/${taskId}`;
  const known = sourceKeys.get(id);
  if (known !== undefined) return known;
  try {
    const recorded = factorySource(runtime.store(entry), taskId);
    const key =
      recorded?.source === "branch" && recorded.commit !== undefined
        ? recorded.commit
        : "worktree";
    sourceKeys.set(id, key);
    return key;
  } catch {
    return "worktree";
  }
}

/**
 * A task's source is recorded when it is created and never changes, and the loop asks for it at
 * every poll for every task of the store: it is read from the log once. A failed read is not kept.
 */
const sourceKeys = new RecentMap<string, string>(4096);

/** What a skip sets aside: the whole factory, or the tasks of one source of its files. */
function scope(entry: RegisteredFactory, source?: string): string {
  return source === undefined ? entry.id : `${entry.id}\n${source}`;
}

function scopeText(source: string | undefined): string {
  if (source === undefined) return "";
  return source === "worktree"
    ? ", its tasks on the working tree"
    : `, its tasks on commit ${source.slice(0, 12)}`;
}

/**
 * What `ofs start` cannot use now: a whole factory (a store that does not open), or the tasks of
 * one source of its files (files that do not validate, on the working tree or one commit; 416).
 * Each is left alone for `delayMs` and then looked at again: a factory's files are read at every
 * run, so a file caught half-way through an edit must not stop the factory for good. The reason
 * is logged once, and again only when it changes.
 */
function brokenFactories(log: (line: string) => void, delayMs: number) {
  const known = new Map<string, { until: number; said: string }>();
  const skippedScope = (key: string) =>
    (known.get(key)?.until ?? 0) > Date.now();
  return {
    skip(entry: RegisteredFactory, said: string, source?: string): void {
      const key = scope(entry, source);
      if (known.get(key)?.said !== said)
        log(
          `skipping factory ${entry.name} (${entry.id})${scopeText(source)}: ${said}`,
        );
      known.set(key, { until: Date.now() + delayMs, said });
    },
    /** The whole factory is set aside, or (with `source`) the tasks of that source are. */
    skipped: (entry: RegisteredFactory, source?: string): boolean =>
      skippedScope(scope(entry)) ||
      (source !== undefined && skippedScope(scope(entry, source))),
  };
}

/** What `reportFailure` reads and changes of the loop. */
interface FailureContext {
  runtime: Runtime;
  log: (line: string) => void;
  broken: ReturnType<typeof brokenFactories>;
  result: StartLoopResult;
  block: (key: string) => void;
}

/** Logs why a run stopped; a factory that cannot be used and a failed task both wait before they are looked at again. */
function reportFailure(
  ctx: FailureContext,
  at: { entry: RegisteredFactory; task: TaskRecord; key: string },
  error: unknown,
): void {
  const { entry, task, key } = at;
  if (error instanceof TaskBusyError) {
    ctx.log(`${describeTask(entry, task)} is run by another process`);
  } else if (error instanceof FactoryChangedError) {
    // Not an error of the run: the task waits for a person (decision 257). It is
    // looked at again after the delay, when it may have been accepted.
    ctx.block(key);
    ctx.log(error.message);
  } else if (error instanceof StaleBuildError) {
    // The files changed between the build and the run (decision 260): nothing was
    // logged, and the next poll runs the task on a build of the files as they are now.
    ctx.log(error.message);
  } else if (error instanceof FactoryNotRunnableError) {
    // The list holds the errors that stop the factory and the warnings found with them, so each line says which it is.
    const said = `${error.message}${error.diagnostics.map((d) => `\n  ${d.severity} ${d.code} ${d.message}`).join("")}`;
    // Only the tasks on the same files wait: the working tree's, or one commit's (416).
    ctx.broken.skip(entry, said, sourceKeyOf(ctx.runtime, entry, task.id));
  } else {
    ctx.result.errors += 1;
    ctx.block(key);
    ctx.log(
      `${describeTask(entry, task)} stopped with an error: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** How a run ended, for its line in the log. */
function outcomeText(outcome: RunOutcome): string {
  if (outcome.cut === "command")
    return "stopped in its command, which may have had effects: the next start fails the task, and ofs retry runs the command again";
  if (outcome.cut !== undefined)
    return `stopped during ${outcome.cut}; the next start runs that step again`;
  const gate = outcome.openGates[0];
  // Only a stop ends a run whose task could go on.
  const status =
    outcome.status === "running" || outcome.status === "queued"
      ? "stopped; the next start goes on from its last committed step"
      : outcome.status;
  return `${status}${outcome.failureReason ? `: ${outcome.failureReason}` : ""}${gate ? ` at gate ${gate.gate} (${gate.id})` : ""}`;
}

/** What the log says when `ofs stop` asks, with `steps` running. */
function askedText(how: StopHow, steps: number): string {
  return how === "now"
    ? "ofs stop --now: quitting at once"
    : `ofs stop: no new step starts; waiting for ${stepCount(steps)} to end`;
}

/** Waits until the work in flight has ended. Returns true when `quit` cut the wait short. */
async function endWork(
  runtime: Runtime,
  ended: Promise<unknown>,
  quit: AbortSignal,
): Promise<boolean> {
  await Promise.race([ended, aborted(quit)]);
  if (!quit.aborted) return false;
  // The runs give up their leases as their work ends, so the next start need not wait for them.
  const grace = sleep(QUIT_GRACE_MS);
  const agents = runtime.closeAgents().catch(() => undefined);
  await Promise.race([Promise.all([ended, agents]), grace.done]);
  grace.wake();
  return true;
}

/** Something the loop tells how far each factory's log has come, and never waits for. */
export interface LogFollower {
  /** How much of its work runs now; the loop is not drained while it is not 0. */
  readonly busy: number;
  look(factory: RegisteredFactory, lastSeq: number): void;
  /** Ends what runs. */
  end(): Promise<void>;
}

const NO_FOLLOWER: LogFollower = {
  busy: 0,
  look: () => undefined,
  end: () => Promise.resolve(),
};

const followerOf = (
  options: StartLoopOptions,
  log: (line: string) => void,
  wake: () => void,
): LogFollower => options.deliveries?.(log, wake) ?? NO_FOLLOWER;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A task that could run now, if it had a slot. */
interface Ready {
  entry: RegisteredFactory;
  store: Store;
  task: TaskRecord;
}

const taskKey = (entry: RegisteredFactory, task: TaskRecord) =>
  `${entry.id}/${task.id}`;

/** What `giveSlots` asks and changes of the loop. */
interface SlotLoop {
  asker: SlotAsker;
  limits: MachineConfig["limits"];
  stop: AbortSignal;
  held: (entry: RegisteredFactory, task: TaskRecord) => boolean;
  launch: (
    entry: RegisteredFactory,
    task: TaskRecord,
    slot: WaitedSlot,
  ) => void;
}

/**
 * Asks for a slot for each ready task, those that go first (`slots.ts`) before the others of
 * every factory, and starts each that gets one. Returns how many still wait for one.
 */
function giveSlots(ready: readonly Ready[], loop: SlotLoop): number {
  const asks = oneTryEach(ready).map(({ entry, store, task }) => ({
    entry,
    task,
    request: slotRequestOf(entry, store, task.id, loop.limits),
  }));
  const waits = new Set<string>();
  for (const { entry, task, request } of [
    ...asks.filter((ask) => ask.request.urgent === true),
    ...asks.filter((ask) => ask.request.urgent !== true),
  ]) {
    if (loop.stop.aborted) break;
    // A run may have ended, or been set aside, while the list was read.
    if (loop.held(entry, task)) continue;
    const slot = loop.asker.tryAcquire(request);
    if (slot === undefined) waits.add(taskKey(entry, task));
    else loop.launch(entry, task, slot);
  }
  // A task that is not ready any more (cancelled, run by another process) keeps no place.
  loop.asker.keep(waits);
  return waits.size;
}

export async function runStartLoop(
  runtime: Runtime,
  options: StartLoopOptions = {},
): Promise<StartLoopResult> {
  const log = options.log ?? (() => undefined);
  const lock = runtime.machine.acquireRuntimeLock();
  if (!lock.held) throw new RuntimeBusyError(lock.holder?.pid ?? 0);
  runtime.configFile.onNotice = log;
  const inFlight = new Map<string, Promise<void>>();
  const asker = new SlotAsker(runtime.machine);
  const blockedUntil = new Map<string, number>();
  const ends = new SettledEnds();
  const result: StartLoopResult = { runs: 0, errors: 0, quit: false };
  const retryDelayMs = options.retryDelayMs ?? 60_000;
  let wake: (() => void) | undefined;
  const watch = watchStop({
    asked: lock.held.stopAsked,
    askedBy: lock.held.stopActor,
    signal: options.signal,
    everyMs: runtime.pollMs,
    onAsked: (how) => log(askedText(how, inFlight.size)),
  });

  /** How long something broken is left alone: the delay, or for good under `--drain`. */
  const holdMs = options.drain ? Number.POSITIVE_INFINITY : retryDelayMs;
  const broken = brokenFactories(log, holdMs);

  /** Holds a task back: until the next look after the delay, or for good under `--drain`. */
  const block = (key: string) => blockedUntil.set(key, Date.now() + holdMs);
  const failures: FailureContext = { runtime, log, broken, result, block };
  const wakeLoop = () => wake?.();
  const polls = new PollScheduler(runtime, log, wakeLoop);
  const work = new FoundWork(runtime, log, wakeLoop, watch.stop);
  const deliveries = followerOf(options, log, wakeLoop);
  const idle = (pending: number) =>
    inFlight.size + pending + polls.busy + work.busy + deliveries.busy === 0;

  const launch = (
    entry: RegisteredFactory,
    task: TaskRecord,
    slot: WaitedSlot,
  ) => {
    const key = taskKey(entry, task);
    result.runs += 1;
    log(`running ${describeTask(entry, task)} (${task.status})`);
    const run = (async () => {
      try {
        // A build of the files as they are now; a task still running on an older one keeps it.
        // Read from the task's own source: a branch task stays on its commit (415).
        const use = await runtime.use(entry, task.id);
        let outcome: RunOutcome;
        try {
          outcome = await use.build.executor.run(task.id, {
            ...watch,
            actor: RUNTIME_ACTOR,
            slotWaitedMs: slot.waitedMs,
          });
        } finally {
          await use.done();
        }
        // A finished task was run for the steps its end owed: once per process is enough.
        if (TERMINAL_STATUSES.includes(task.status))
          blockedUntil.set(key, Number.POSITIVE_INFINITY);
        log(`${describeTask(entry, task)} ${outcomeText(outcome)}`);
      } catch (error) {
        reportFailure(failures, { entry, task, key }, error);
      } finally {
        slot.release();
        inFlight.delete(key);
        // Close the builds no run holds any more: a commit whose last task ended, or every
        // build of the factory when none of its tasks runs.
        await runtime.releaseIdle(entry).catch(() => undefined);
        wake?.();
      }
    })();
    inFlight.set(key, run);
  };

  const held = (entry: RegisteredFactory, task: TaskRecord) => {
    const key = taskKey(entry, task);
    return (
      inFlight.has(key) ||
      (blockedUntil.get(key) ?? 0) > Date.now() ||
      broken.skipped(entry, sourceKeyOf(runtime, entry, task.id))
    );
  };

  /** The tasks of the factory that could run now. Its triggers and other work are looked at too. */
  const readyOf = async (
    config: MachineConfig,
    entry: RegisteredFactory,
  ): Promise<Ready[]> => {
    let store: Store;
    try {
      store = runtime.store(entry);
    } catch (error) {
      broken.skip(entry, messageOf(error));
      return [];
    }
    // Poll triggers that are due start polls in the background, and schedules that are due queue
    // their task here; each task is picked up below within the same limits as every other task.
    await polls.look(entry, store).catch((error: unknown) => {
      log(`triggers of ${entry.name}: ${messageOf(error)}`);
    });
    work.look(entry, store, config);
    deliveries.look(entry, store.maxSeq());
    const tasks = await runnableTasks(runtime, entry, store, ends, (task) =>
      held(entry, task),
    );
    return tasks.map((task) => ({ entry, store, task }));
  };

  try {
    while (!watch.stop.aborted) {
      const config = runtime.config();
      // Every factory is read before a slot is given: a task that goes first may be of any.
      const ready: Ready[] = [];
      for (const entry of config.factories) {
        if (watch.stop.aborted) break;
        if (broken.skipped(entry)) continue;
        ready.push(...(await readyOf(config, entry)));
      }
      const { limits } = config;
      const { stop } = watch;
      const pending = giveSlots(ready, { asker, limits, stop, held, launch });
      // After the slots, so that no run waits for it; a task that got none is titled all the same.
      for (const { entry, task } of ready) runtime.writeTitle(entry, task.id);
      // Drained: no run, no task that waits for a slot, and no poll that may queue one.
      if (options.drain && idle(pending)) {
        await Promise.race([runtime.titlesWritten(), aborted(watch.stop)]);
        break;
      }
      const pause = sleep(runtime.pollMs, watch.stop);
      wake = pause.wake;
      await pause.done;
    }
    // No slot is asked for any more, while the steps that run may take long to end.
    asker.end();
    const ended = Promise.all([polls.settle(), work.settle()]).then(() =>
      Promise.allSettled(inFlight.values()),
    );
    result.quit = await endWork(runtime, ended, watch.quit);
  } finally {
    asker.end();
    await deliveries.end();
    watch.end();
    lock.held.release();
  }
  return result;
}
