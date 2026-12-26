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
import { TERMINAL_STATUSES, type TaskRecord } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { telemetry } from "../telemetry/telemetry.js";
import { becomeRunner } from "./become-runner.js";
import type { HandedTo, RunnerBuild } from "./handover.js";
import type { Startable } from "./give-slots.js";
import { lastSteps } from "./last-steps.js";
import { NO_FOLLOWER, type LogFollower } from "./log-follower.js";
import type { StopHow } from "./machine.js";
import { FactoryNotRunnableError, type Runtime } from "./runtime.js";
import { BesideTasks } from "./beside-tasks.js";
import { recorded } from "./recording.js";
import { runOnBuild } from "./run-on-build.js";
import { notLoaded, RunnerHolds, taskKey } from "./runner-holds.js";
import { brokenFactories, filesOf, setAside } from "./set-aside.js";
import { sleep } from "./sleep.js";
import { SlotAsker, type WaitedSlot } from "./slots.js";
import { aborted, stepCount, type StopSide, watchStop } from "./stop.js";
import {
  noteHandovers,
  noteTakenBack,
  OldRunners,
  thisBuild,
} from "./taking-over.js";
import { looks } from "./start-look.js";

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

export interface StartLoopResult {
  /** Runs started by this process. */
  runs: number;
  /** Runs that ended with an error (the task stays where it was). */
  errors: number;
  /** `ofs stop --now` ended the loop: work it left behind must not keep the process alive. */
  quit: boolean;
}

const describeTask = (entry: RegisteredFactory, task: TaskRecord) =>
  `${entry.name} ${task.id}`;

/** What `reportFailure` reads and changes of the loop. */
interface FailureContext {
  runtime: Runtime;
  log: (line: string) => void;
  broken: ReturnType<typeof brokenFactories>;
  result: StartLoopResult;
  /** Leaves the task alone for the retry delay, or until this time; `why` is for other processes. */
  block: (key: string, why?: string, until?: number) => void;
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
    if (TERMINAL_STATUSES.includes(task.status))
      ctx.block(key, undefined, Number.POSITIVE_INFINITY);
    else ctx.block(key, notLoaded(error.message));
    ctx.log(error.message);
  } else if (error instanceof FactoryNotRunnableError) {
    // The list holds the errors that stop the factory and the warnings found with them, so each line says which it is.
    const said = `${error.message}${error.diagnostics.map((d) => `\n  ${d.severity} ${d.code} ${d.message}`).join("")}`;
    // Only the tasks on the same files wait (416).
    ctx.broken.skip(entry, said, filesOf(ctx.runtime, entry, task.id));
  } else {
    ctx.result.errors += 1;
    const message = messageOf(error);
    ctx.block(key, `its last run stopped with an error: ${message}`);
    ctx.log(`${describeTask(entry, task)} stopped with an error: ${message}`);
  }
}

/** How a run ended, for its line in the log. */
function outcomeText(outcome: RunOutcome): string {
  if (outcome.paused === true)
    return `is paused${outcome.cut === undefined ? "" : `: its ${outcome.cut} was stopped`}; it goes on with: ofs resume ${outcome.taskId}`;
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

const followerOf = (
  options: StartLoopOptions,
  log: (line: string) => void,
  wake: () => void,
): LogFollower => options.deliveries?.(log, wake) ?? NO_FOLLOWER;

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Runs the task until it waits, ends or is stopped, and logs how that went. */
async function runTask(
  ctx: FailureContext,
  side: StopSide,
  { entry, task }: Startable,
  { waitedMs }: WaitedSlot,
): Promise<void> {
  const { runtime, log, block } = ctx;
  const key = taskKey(entry.id, task.id);
  log(`running ${describeTask(entry, task)} (${task.status})`);
  try {
    const outcome = await runOnBuild(runtime, entry, task.id, {
      ...side,
      actor: RUNTIME_ACTOR,
      slotWaitedMs: waitedMs,
    });
    // A finished task was run for the steps its end owed: once per process is enough.
    if (TERMINAL_STATUSES.includes(task.status))
      block(key, undefined, Number.POSITIVE_INFINITY);
    // It waits for an edit of the machine config: looked at again after the delay.
    if (outcome.held !== undefined && outcome.paused !== true)
      block(key, outcome.held);
    log(`${describeTask(entry, task)} ${outcomeText(outcome)}`);
  } catch (error) {
    reportFailure(ctx, { entry, task, key }, error);
  }
}

/** How long something broken is left alone: the delay, or for good under `--drain`. */
const holdMsOf = ({ drain, retryDelayMs = 60_000 }: StartLoopOptions) =>
  drain ? Number.POSITIVE_INFINITY : retryDelayMs;

export async function runStartLoop(
  runtime: Runtime,
  options: StartLoopOptions = {},
): Promise<StartLoopResult> {
  const log = options.log ?? (() => undefined);
  const { build = thisBuild() } = options;
  const lock = await becomeRunner(runtime, { ...options, build }, log);
  runtime.configFile.onNotice = log;
  const asker = new SlotAsker(runtime.machine);
  const holds = new RunnerHolds(lock.tellHolds);
  const result: StartLoopResult = { runs: 0, errors: 0, quit: false };
  let wake: (() => void) | undefined;
  /** What runs beside the tasks: one for each time this runner began to start steps. */
  const besides: BesideTasks[] = [];
  const watch = watchStop({
    asked: lock.stopAsked,
    askedBy: lock.stopActor,
    signal: options.signal,
    everyMs: runtime.pollMs,
    onAsked: (how) => {
      const trials = besides.reduce((sum, { bench }) => sum + bench.running, 0);
      log(askedText(how, inFlight.size + trials, lock.handedTo()));
    },
  });

  const holdMs = holdMsOf(options);
  const broken = brokenFactories(log, holdMs, holds);
  const { inFlight, block, held } = setAside(runtime, holds, holdMs);
  const failures: FailureContext = { runtime, log, broken, result, block };
  const wakeLoop = () => wake?.();

  const launch = (side: StopSide, at: Startable, slot: WaitedSlot) => {
    const key = taskKey(at.entry.id, at.task.id);
    result.runs += 1;
    const run = (async () => {
      try {
        await runTask(failures, side, at, slot);
      } finally {
        slot.release();
        inFlight.delete(key);
        // Close the builds no run holds any more.
        await runtime.releaseIdle(at.entry).catch(() => undefined);
        wake?.();
      }
    })();
    inFlight.set(key, run);
  };

  /** Starts steps until this runner is asked to stop or, with `drain`, has nothing left. */
  const startSteps = async (side: StopSide): Promise<void> => {
    // What this process still does from before it handed over is not begun a second time.
    const earlier = [...besides];
    const old = new OldRunners(runtime, () => earlier.flatMap((b) => b.keys));
    const on = { ...side, log, wake: wakeLoop, holdMs };
    const deliveries = followerOf(options, log, wakeLoop);
    const beside = new BesideTasks(runtime, { on, old, deliveries });
    besides.push(beside);
    // A step that a runner which hands over still runs may leave the next one to this.
    const idle = (pending: number) =>
      besides.every(({ busy }) => !busy) &&
      inFlight.size + pending === 0 &&
      !old.any;

    const look = looks({
      ...side,
      runtime,
      asker,
      holds,
      holdMs,
      log,
      held,
      broken,
      beside,
      launch: (at, slot) => launch(side, at, slot),
    });
    while (!side.stop.aborted) {
      old.look();
      const began = performance.now();
      const { ready, pending } = await look();
      telemetry.count("scheduler.round", performance.now() - began);
      holds.publish();
      // After the slots, so that no run waits for it; a task that got none is titled all the same.
      for (const { entry, task } of ready) runtime.writeTitle(entry, task.id);
      // Drained: no run, no task that waits for a slot, and no poll that may queue one.
      if (options.drain && idle(pending)) {
        await Promise.race([runtime.titlesWritten(), aborted(side.stop)]);
        break;
      }
      const pause = sleep(runtime.pollMs, side.stop);
      wake = pause.wake;
      await pause.done;
    }
  };

  /** Waits for what runs. False when this is the runner again, and the wait was not over. */
  const endSteps = async (side: StopSide): Promise<boolean> => {
    // No slot is asked for any more, while the steps that run may take long to end.
    asker.end();
    holds.end();
    // Said now, and again with each thing that ends.
    wake = () => lock.stillDoes(besides.flatMap(({ keys }) => keys));
    wake();
    const last = await lastSteps(runtime, {
      ended: Promise.all(besides.map((one) => one.settle())).then(() =>
        Promise.allSettled(inFlight.values()),
      ),
      quit: side.quit,
      takeBack: (replaced) => {
        const at = lock.takeBack(replaced);
        // At once: what ends now is no longer said to a runner that took over.
        if (at.kind === "again") wake = undefined;
        return at;
      },
    });
    if (last.kind !== "again") {
      result.quit = last.kind === "quit";
      return true;
    }
    noteTakenBack(runtime, last, build.version, log);
    return false;
  };

  const stops = () => lock.stops();
  options.signal?.addEventListener("abort", stops, { once: true });
  let failed = true;
  try {
    if (options.signal?.aborted) stops();
    options.onHeld?.();
    noteHandovers(runtime, log);
    let { side } = watch;
    for (;;) {
      // Its own operations are for no single task; each task it runs is recorded as that task's.
      await recorded(runtime, {}, () => startSteps(side));
      if (await endSteps(side)) break;
      side = watch.again();
    }
    failed = false;
  } finally {
    options.signal?.removeEventListener("abort", stops);
    asker.end();
    await Promise.all(besides.map((one) => one.end()));
    watch.end();
    lock.release(failed);
  }
  return result;
}
