/**
 * What a runner does about a task that is cancelled or stopped while it works on it. `ofs cancel` only
 * writes `task.cancelled` (`ofs stop <task>`: `task.paused`) to the state store, usually from another process, so the runner has to
 * look: the timer that renews the task's lease also reads the task's status, and aborts the work
 * in flight (an agent turn, a check, a command stage, a gate's `openIf`) when it says
 * `cancelled`, or a stop of the task stands. The work is stopped through the abort signal the driver and the command runner
 * honour, and the log gets one `work.stopped` event (docs/execution.md, decision 378). A runtime
 * process that was told to quit at once (`ofs stop --now`) stops its work the same way.
 */
import { LeaseLostError } from "./errors.js";
import { newEvent, type NewEvent } from "./events.js";
import type { Store } from "./store.js";
import { TaskStoppedError } from "./task-stopped.js";

/**
 * How often a runner looks whether its task was cancelled, and during a turn whether a message
 * came, when the embedder names no interval.
 */
export const DEFAULT_CANCEL_POLL_MS = 500;

/** The reason a run's abort signal carries when the task was cancelled while the run worked on it. */
class TaskCancelledError extends Error {
  readonly taskId: string;
  constructor(taskId: string) {
    super(`task ${taskId} was cancelled`);
    this.taskId = taskId;
  }
}

/** Whether a stop of the task stands, which cuts the step that runs. */
export const isStopped = (store: Store, taskId: string): boolean =>
  store.pauses.of(taskId)?.how === "stop";

/** The reason a run's abort signal carries when the runner was told to quit at once. */
class RuntimeQuitError extends Error {
  constructor() {
    super("the runner was told to quit at once");
  }
}

/** Why the work in flight was stopped from outside its run. */
type StoppedFor = WorkStoppedPayloadMap["work.stopped"]["reason"];

/** The payload of `work.stopped` (docs/events.md). */
export interface WorkStoppedPayloadMap {
  "work.stopped": {
    /** The phase whose work was stopped: `turn`, `checks`, `command`, `gates`, `edges`, ... */
    during: string;
    /**
     * Why. `cancelled`: the task was cancelled while the work ran. `quit`: the runner was
     * told to quit at once (`ofs stop --now`), and the task goes on at the next start. `stopped`:
     * the task itself was stopped (`ofs stop <task>`), and goes on once it is resumed.
     */
    reason: "cancelled" | "quit" | "stopped";
    /** What the stopped work ended with, when it said something (the driver's error). */
    message?: string;
  };
}

interface RunWatchAsk {
  store: Store;
  taskId: string;
  /** The lease owner of this run. */
  owner: string;
  leaseTtlMs: number;
  /** How often the task's status is read. Default 500 ms. */
  pollMs: number | undefined;
  /** Aborted when the runner quits at once: the work in flight is stopped too. */
  quit: AbortSignal | undefined;
}

export interface RunWatch {
  /** Aborted with `LeaseLostError`, `TaskCancelledError`, `TaskStoppedError` or `RuntimeQuitError`. */
  readonly signal: AbortSignal;
  stop(): void;
}

/**
 * How a runner holds a task: for how long without a sign, unless a caller says otherwise, and how
 * often it renews the lease in that time. Two runners of one home hold to the same: a change raises
 * `BESIDE_FORMAT` (`src/runtime/runtime-tables.ts`).
 */
export const LEASE = { ttlMs: 60_000, renewals: 3 };

/**
 * One timer per run: it renews the lease every third of its time to live, as before, and reads
 * the task's status every `pollMs` (or at every renewal, when that comes sooner).
 */
export function watchRun(ask: RunWatchAsk): RunWatch {
  const { store, taskId, owner, leaseTtlMs } = ask;
  const controller = new AbortController();
  const renewEvery = Math.max(10, Math.floor(leaseTtlMs / LEASE.renewals));
  const every = Math.min(
    renewEvery,
    Math.max(10, ask.pollMs ?? DEFAULT_CANCEL_POLL_MS),
  );
  const ticksToRenew = Math.max(1, Math.floor(renewEvery / every));
  let ticks = 0;
  const timer = setInterval(() => {
    ticks += 1;
    try {
      if (
        ticks % ticksToRenew === 0 &&
        !store.renewLease(taskId, owner, leaseTtlMs)
      )
        controller.abort(new LeaseLostError(taskId));
      else if (store.getTask(taskId)?.status === "cancelled")
        controller.abort(new TaskCancelledError(taskId));
      else if (isStopped(store, taskId))
        controller.abort(new TaskStoppedError(taskId));
    } catch {
      // The store may be busy or closed; the next commit checks ownership again.
    }
  }, every);
  timer.unref();
  const { quit } = ask;
  const onQuit = () => controller.abort(new RuntimeQuitError());
  if (quit?.aborted) onQuit();
  else quit?.addEventListener("abort", onQuit, { once: true });
  return {
    signal: controller.signal,
    stop: () => {
      clearInterval(timer);
      quit?.removeEventListener("abort", onQuit);
    },
  };
}

/** Why the run's work was stopped from outside; `undefined` when it was not (a lost lease included). */
export function stoppedFor(signal: AbortSignal): StoppedFor | undefined {
  if (signal.reason instanceof TaskCancelledError) return "cancelled";
  if (signal.reason instanceof TaskStoppedError) return "stopped";
  return signal.reason instanceof RuntimeQuitError ? "quit" : undefined;
}

/** The event for work that was stopped from outside its run; `error` is what the work threw. */
export function workStopped(
  during: string,
  reason: StoppedFor,
  error: unknown,
): NewEvent {
  const payload: WorkStoppedPayloadMap["work.stopped"] = { during, reason };
  if (
    !(
      error instanceof TaskCancelledError ||
      error instanceof TaskStoppedError ||
      error instanceof RuntimeQuitError
    )
  )
    payload.message = error instanceof Error ? error.message : String(error);
  return newEvent("work.stopped", payload);
}
