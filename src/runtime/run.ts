/**
 * Running a task in this process: wait for a machine-wide run slot, run the task with the
 * factory's executor until it completes, fails or waits at a gate, and report every new event
 * as it is committed. When another process already runs the task, follow its log instead.
 */
import { TaskBusyError, UnknownTaskError } from "../exec/errors.js";
import type { OfsEvent } from "../exec/events.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type Store,
  type TaskStatus,
} from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { Held } from "./machine.js";
import type { FactoryRuntime, Runtime } from "./runtime.js";
import { sleep } from "./sleep.js";

/**
 * A run of the task stopped with an error before the task reached a stable state (for example
 * the agent could not start, was not signed in, or rejected the model). The task keeps its
 * state and workspace; `status` is what it is now.
 */
export class TaskRunError extends Error {
  readonly factory: RegisteredFactory;
  readonly taskId: string;
  readonly status: TaskStatus;

  constructor(
    factory: RegisteredFactory,
    taskId: string,
    status: TaskStatus,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.factory = factory;
    this.taskId = taskId;
    this.status = status;
    this.name = "TaskRunError";
  }

  /** True when the agent's error says the model does not exist or is not available. */
  get aboutModel(): boolean {
    return (
      /\bmodel\b/i.test(this.message) &&
      /(not[ _-]?found|not available|unavailable|not exist|doesn't exist|unknown|invalid|no access|not have access|not supported|unsupported)/i.test(
        this.message,
      )
    );
  }
}

export interface RunHooks {
  /** Every new event of the task, in log order. */
  onEvent?: (event: OfsEvent) => void;
  /** Called once when the run has to wait for a free slot, with a message saying so. */
  onWait?: (message: string) => void;
  /** Called once when another process runs the task and this one follows its log. */
  onFollow?: (message: string) => void;
  signal?: AbortSignal;
}

export interface TaskOutcome {
  factory: RegisteredFactory;
  taskId: string;
  status: TaskStatus;
  failureReason?: string;
  openGates: GateRecord[];
  /** True when another process ran the task and this one only followed its log. */
  followed: boolean;
}

/** Emits the task's events after `seq`, returns the new last seq. */
function emitNew(
  store: Store,
  taskId: string,
  after: number,
  onEvent?: (event: OfsEvent) => void,
): number {
  let last = after;
  for (const event of store.events(taskId)) {
    if (event.seq <= after) continue;
    onEvent?.(event);
    last = event.seq;
  }
  return last;
}

/** The seq of the task's last event (0 when it has none). */
export function lastSeq(store: Store, taskId: string): number {
  const events = store.events(taskId);
  return events[events.length - 1]?.seq ?? 0;
}

function outcome(
  store: Store,
  factory: RegisteredFactory,
  taskId: string,
  followed: boolean,
): TaskOutcome {
  const task = store.getTask(taskId);
  if (!task) throw new UnknownTaskError(taskId);
  const out: TaskOutcome = {
    factory,
    taskId,
    status: task.status,
    openGates: store.listGates({ taskId, status: "open" }),
    followed,
  };
  if (task.failureReason !== undefined) out.failureReason = task.failureReason;
  return out;
}

/** True when the task can make progress now (not finished and not waiting on an open gate). */
export function runnable(store: Store, taskId: string): boolean {
  const task = store.getTask(taskId);
  if (!task || TERMINAL_STATUSES.includes(task.status)) return false;
  return !(
    task.status === "waiting_gate" &&
    store.listGates({ taskId, status: "open" }).length > 0
  );
}

/** Waits for a free slot (machine limit and factory share). */
export async function acquireSlot(
  runtime: Runtime,
  factory: RegisteredFactory,
  taskId: string,
  hooks: RunHooks = {},
): Promise<Held | undefined> {
  let told = false;
  for (;;) {
    const config = runtime.config();
    const share =
      config.limits.factories[factory.id] ??
      config.limits.factories[factory.name];
    const held = runtime.machine.tryAcquireSlot({
      factoryId: factory.id,
      taskId,
      limit: config.limits.parallelRuns,
      ...(share !== undefined ? { share } : {}),
    });
    if (held) return held;
    if (hooks.signal?.aborted) return undefined;
    if (!told) {
      told = true;
      const busy = runtime.machine.slots();
      const limit = `${config.limits.parallelRuns} at a time${share !== undefined ? `, ${share} for ${factory.name}` : ""}`;
      hooks.onWait?.(
        `waiting for a free run slot (${busy.length} task${busy.length === 1 ? "" : "s"} running; limit ${limit})`,
      );
    }
    await sleep(runtime.pollMs, hooks.signal).done;
  }
}

/**
 * Runs the task in this process until it completes, fails or waits at a gate. Takes a slot
 * first. If another process holds the task, follows its log until it settles.
 */
export async function runTask(
  runtime: Runtime,
  prepared: FactoryRuntime,
  taskId: string,
  hooks: RunHooks = {},
  since = 0,
): Promise<TaskOutcome> {
  const { store, entry } = prepared;
  let seq = since;
  let followed = false;
  if (!store.getTask(taskId)) throw new UnknownTaskError(taskId);
  for (;;) {
    seq = emitNew(store, taskId, seq, hooks.onEvent);
    if (!runnable(store, taskId) || hooks.signal?.aborted)
      return outcome(store, entry, taskId, followed);
    if (leaseHeld(store, taskId)) {
      if (!followed)
        hooks.onFollow?.(
          `task ${taskId} is being run by another process; following its log`,
        );
      followed = true;
      seq = await follow(runtime, store, taskId, seq, hooks);
      continue;
    }
    const slot = await acquireSlot(runtime, entry, taskId, hooks);
    if (!slot) return outcome(store, entry, taskId, followed);
    const unsubscribe = prepared.onStep((info) => {
      if (info.taskId === taskId)
        seq = emitNew(store, taskId, seq, hooks.onEvent);
    });
    try {
      await prepared.executor.run(taskId);
    } catch (error) {
      if (!(error instanceof TaskBusyError)) {
        seq = emitNew(store, taskId, seq, hooks.onEvent);
        throw new TaskRunError(
          entry,
          taskId,
          store.getTask(taskId)?.status ?? "queued",
          error,
        );
      }
      // Another process took the task between our check and the run: follow it.
    } finally {
      unsubscribe();
      slot.release();
    }
    seq = emitNew(store, taskId, seq, hooks.onEvent);
    if (!leaseHeld(store, taskId))
      return outcome(store, entry, taskId, followed);
  }
}

function leaseHeld(store: Store, taskId: string): boolean {
  const lease = store.leaseOwner(taskId);
  return lease !== undefined && lease.expiresAt > store.now();
}

/** Follows a task another process runs, until its lease is gone or the task settles. */
async function follow(
  runtime: Runtime,
  store: Store,
  taskId: string,
  since: number,
  hooks: RunHooks,
): Promise<number> {
  let seq = since;
  while (
    leaseHeld(store, taskId) &&
    runnable(store, taskId) &&
    !hooks.signal?.aborted
  ) {
    await sleep(runtime.pollMs, hooks.signal).done;
    seq = emitNew(store, taskId, seq, hooks.onEvent);
  }
  return seq;
}
