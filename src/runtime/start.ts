/**
 * The long-running runner (`ofs start`): for every registered factory it picks up
 * queued tasks, tasks whose gate was answered, and tasks left running by a process that died,
 * and runs them within the machine's parallel limit. One such process per `$OFS_HOME` (a lock
 * with a heartbeat in `runtime.db`).
 */
import { type Actor, RUNTIME_ACTOR } from "../exec/actor.js";
import { TaskBusyError } from "../exec/errors.js";
import type { RunOutcome } from "../exec/executor.js";
import { FactoryCopyError } from "../exec/factory-copy.js";
import { factoryState, shortDigest } from "../exec/factory-digest.js";
import { oneTryEach } from "../exec/limit-wait.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../exec/store.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { taskFinallySteps } from "./finally.js";
import type { HandedTo, RunnerBuild } from "./handover.js";
import { NO_FOLLOWER, type LogFollower } from "./log-follower.js";
import type { HeldRuntime, StopHow } from "./machine.js";
import { FactoryNotRunnableError, type Runtime } from "./runtime.js";
import { BesideTasks } from "./beside-tasks.js";
import { runnable } from "./run.js";
import { runOnBuild } from "./run-on-build.js";
import { sleep } from "./sleep.js";
import { SlotAsker, slotRequestOf, type WaitedSlot } from "./slots.js";
import { aborted, stepCount, watchStop } from "./stop.js";
import { noteHandovers, OldRunners, thisBuild } from "./taking-over.js";

export class RuntimeBusyError extends Error {
  readonly pid: number;

  constructor(pid: number) {
    super(`another runner (pid ${pid}) is running on this OFS_HOME`);
    this.pid = pid;
  }
}

/** This build cannot run beside a runner that is alive; nothing was changed. */
export class RunnerRefusedError extends Error {}

export interface StartLoopOptions {
  /** Takes over from the runner of this home, when one is alive, as whoever asks for it. */
  takeOver?: { actor: Actor } | undefined;
  /** Called once this process is the runner, before anything runs. */
  onHeld?: () => void;
  /** What this build is, for a runner that is alive (tests: another build). */
  build?: RunnerBuild | undefined;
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
 * finished task found to owe nothing is settled in the store: no runner reads it again.
 */
function runnableTasks(
  store: Store,
  held: (task: TaskRecord) => boolean,
): TaskRecord[] {
  const out: TaskRecord[] = [];
  const settled: string[] = [];
  // Read before the tasks: an end written after this is not settled by this look.
  const seq = store.maxSeq();
  for (const task of store.tasksToLookAt()) {
    const finished = TERMINAL_STATUSES.includes(task.status);
    if (held(task) || leased(store, task.id)) continue;
    const steps = finished ? taskFinallySteps(store, task.id) : [];
    if (runnable(store, task.id, steps)) out.push(task);
    else if (finished) settled.push(task.id);
  }
  try {
    if (settled.length > 0) store.settleEnds(settled, seq);
  } catch {
    // Another process holds the store: the next look finds the same tasks and settles them.
  }
  return out;
}

const describeTask = (entry: RegisteredFactory, task: TaskRecord) =>
  `${entry.name} ${task.id}`;

/** The files a task runs on: its copy of the factory, by digest. */
const filesOf = (runtime: Runtime, entry: RegisteredFactory, taskId: string) =>
  factoryState(runtime.store(entry), taskId).digest;

/** What a skip sets aside: the whole factory, or the tasks that run on one copy of its files. */
function scope(entry: RegisteredFactory, files?: string): string {
  return files === undefined ? entry.id : `${entry.id}\n${files}`;
}

const scopeText = (files: string | undefined): string =>
  files === undefined ? "" : `, its tasks on files ${shortDigest(files)}`;

/**
 * What `ofs start` cannot use now: a whole factory (a store that does not open), or the tasks that
 * run on one copy of its files (this machine cannot run it). Each is left alone for `delayMs` and
 * then looked at again. The reason is logged once, and again only when it changes.
 */
function brokenFactories(log: (line: string) => void, delayMs: number) {
  const known = new Map<string, { until: number; said: string }>();
  const skippedScope = (key: string) =>
    (known.get(key)?.until ?? 0) > Date.now();
  return {
    skip(entry: RegisteredFactory, said: string, files?: string): void {
      const key = scope(entry, files);
      if (known.get(key)?.said !== said)
        log(
          `skipping factory ${entry.name} (${entry.id})${scopeText(files)}: ${said}`,
        );
      known.set(key, { until: Date.now() + delayMs, said });
    },
    /** The whole factory is set aside, or (with `files`) the tasks on those are. */
    skipped: (entry: RegisteredFactory, files?: string): boolean =>
      skippedScope(scope(entry)) ||
      (files !== undefined && skippedScope(scope(entry, files))),
  };
}

/** What `reportFailure` reads and changes of the loop. */
interface FailureContext {
  runtime: Runtime;
  log: (line: string) => void;
  broken: ReturnType<typeof brokenFactories>;
  result: StartLoopResult;
  /** Leaves the task alone: for the retry delay, or until this time. */
  block: (key: string, until?: number) => void;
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
  } else if (error instanceof FactoryCopyError) {
    // Not an error of the run: the task waits for a person, and its log says so too. It is
    // looked at again after the delay, when it may have been moved to the present files. A
    // finished task cannot be moved, so it is said once.
    const finished = TERMINAL_STATUSES.includes(task.status);
    ctx.block(key, finished ? Number.POSITIVE_INFINITY : undefined);
    ctx.log(error.message);
  } else if (error instanceof FactoryNotRunnableError) {
    // The list holds the errors that stop the factory and the warnings found with them, so each line says which it is.
    const said = `${error.message}${error.diagnostics.map((d) => `\n  ${d.severity} ${d.code} ${d.message}`).join("")}`;
    // Only the tasks on the same files wait (416).
    ctx.broken.skip(entry, said, filesOf(ctx.runtime, entry, task.id));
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
  if (outcome.held !== undefined) return `is held: ${outcome.held}`;
  const gate = outcome.openGates[0];
  // Only a stop ends a run whose task could go on.
  const status =
    outcome.status === "running" || outcome.status === "queued"
      ? "stopped; the next runner goes on from its last committed step"
      : outcome.status;
  return `${status}${outcome.failureReason ? `: ${outcome.failureReason}` : ""}${gate ? ` at gate ${gate.gate} (${gate.id})` : ""}`;
}

/** What the log says when `ofs stop` asks, or another runner takes over, with `steps` running. */
function askedText(
  how: StopHow,
  steps: number,
  to: HandedTo | undefined,
): string {
  if (how !== "now" && to !== undefined)
    return `another runner (pid ${to.pid}, version ${to.version}) takes over: no new step starts here; waiting for ${stepCount(steps)} to end`;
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
  /** Reads whether this runner was asked to stop. */
  look: () => void;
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
    loop.look();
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

/** Becomes the runner of this home, or throws why it cannot. */
function becomeRunner(
  { machine }: Runtime,
  { takeOver, build = thisBuild() }: StartLoopOptions,
): HeldRuntime {
  const lock = machine.acquireRuntimeLock({ build, takeOver });
  if (lock.refused !== undefined) throw new RunnerRefusedError(lock.refused);
  if (!lock.held) throw new RuntimeBusyError(lock.holder?.pid ?? 0);
  return lock.held;
}

export async function runStartLoop(
  runtime: Runtime,
  options: StartLoopOptions = {},
): Promise<StartLoopResult> {
  const log = options.log ?? (() => undefined);
  const lock = becomeRunner(runtime, options);
  runtime.configFile.onNotice = log;
  const inFlight = new Map<string, Promise<void>>();
  const asker = new SlotAsker(runtime.machine);
  const blockedUntil = new Map<string, number>();
  const result: StartLoopResult = { runs: 0, errors: 0, quit: false };
  let wake: (() => void) | undefined;
  const watch = watchStop({
    asked: lock.stopAsked,
    askedBy: lock.stopActor,
    signal: options.signal,
    everyMs: runtime.pollMs,
    onAsked: (how) =>
      log(askedText(how, inFlight.size + bench.running, lock.handedTo())),
  });

  /** How long something broken is left alone: the delay, or for good under `--drain`. */
  const holdMs = options.drain
    ? Number.POSITIVE_INFINITY
    : (options.retryDelayMs ?? 60_000);
  const broken = brokenFactories(log, holdMs);

  /** Holds a task back: until the next look after the delay, or for good under `--drain`. */
  const block = (key: string, until = Date.now() + holdMs) =>
    blockedUntil.set(key, until);
  const failures: FailureContext = { runtime, log, broken, result, block };
  const wakeLoop = () => wake?.();
  const old = new OldRunners(runtime);
  const on = { ...watch, log, wake: wakeLoop, holdMs };
  const deliveries = followerOf(options, log, wakeLoop);
  const beside = new BesideTasks(runtime, { on, old, deliveries });
  const { bench } = beside;
  // A step that a runner which hands over still runs may leave the next one to this.
  const idle = (pending: number) =>
    !beside.busy && inFlight.size + pending === 0 && !old.any;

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
        const outcome = await runOnBuild(runtime, entry, task.id, {
          ...watch,
          actor: RUNTIME_ACTOR,
          slotWaitedMs: slot.waitedMs,
        });
        // A finished task was run for the steps its end owed: once per process is enough.
        if (TERMINAL_STATUSES.includes(task.status))
          block(key, Number.POSITIVE_INFINITY);
        // It waits for an edit of the machine config: looked at again after the delay.
        if (outcome.held !== undefined) block(key);
        log(`${describeTask(entry, task)} ${outcomeText(outcome)}`);
      } catch (error) {
        reportFailure(failures, { entry, task, key }, error);
      } finally {
        slot.release();
        inFlight.delete(key);
        // Close the builds no run holds any more.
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
      broken.skipped(entry, filesOf(runtime, entry, task.id))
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
    // What it queues is picked up below, within the same limits as every other task.
    await beside.look(entry, store, config);
    const tasks = runnableTasks(store, (task) => held(entry, task));
    return tasks.map((task) => ({ entry, store, task }));
  };

  const slots = { ...watch, asker, held, launch };

  try {
    options.onHeld?.();
    noteHandovers(runtime, log);
    while (!watch.stop.aborted) {
      const config = runtime.config();
      old.look();
      // Every factory is read before a slot is given: a task that goes first may be of any.
      const ready: Ready[] = [];
      for (const entry of config.factories) {
        if (watch.stop.aborted) break;
        if (broken.skipped(entry)) continue;
        ready.push(...(await readyOf(config, entry)));
      }
      bench.first(config);
      const pending = giveSlots(ready, { ...slots, limits: config.limits });
      bench.rest(config);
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
    // Said now, and again with each thing that ends.
    wake = () => lock.stillDoes(beside.keys);
    wake();
    const ended = beside
      .settle()
      .then(() => Promise.allSettled(inFlight.values()));
    result.quit = await endWork(runtime, ended, watch.quit);
  } finally {
    asker.end();
    await beside.end();
    watch.end();
    lock.release();
  }
  return result;
}
