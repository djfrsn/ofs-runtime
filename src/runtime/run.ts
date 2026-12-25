/**
 * Running a task in this process: wait for a machine-wide run slot, run the task with the
 * factory's executor until it completes, fails or waits at a gate, and report every new event
 * as it is committed. When another process already runs the task, follow its log instead.
 */
import type { Actor } from "../exec/actor.js";
import { TaskBusyError, UnknownTaskError } from "../exec/errors.js";
import type { OfsEvent } from "../exec/events.js";
import { factoryState } from "../exec/factory-digest.js";
import {
  endOwes,
  finallySteps,
  FINALLY_LOG_TYPES,
  type FinallyStep,
} from "../exec/finally-steps.js";
import { limitWaitOf, limitWords, waitLeft } from "../exec/limit-wait.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type Store,
  type TaskRecord,
  type TaskStatus,
} from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { FactoryRuntime, Runtime } from "./runtime.js";
import { sleep } from "./sleep.js";
import { SlotAsker, slotRequestOf, type WaitedSlot } from "./slots.js";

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
  /**
   * Called once when the run has to wait for the time the next run of a command stage is due
   * (`x-ofs.run.retry`) or the agent's usage limit is over, with that time. The CLI writes it to
   * standard error: the wait can last days, and the task's own output on standard output stays
   * what it was.
   */
  onRetryWait?: (message: string) => void;
  /** Called once when another process runs the task and this one follows its log. */
  onFollow?: (message: string) => void;
  signal?: AbortSignal;
  /** Who starts or continues the task, for the events that causes (docs/events.md). */
  actor?: Actor | undefined;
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

/**
 * True when the task can make progress now: not waiting on an open gate, not waiting for a due
 * time that has not come, and either not finished or still owing the `x-ofs.finally` steps of
 * the end it reached (the crash rule, docs/execution.md): to run, or to record as not run when
 * the factory's files changed. The log names those, so `steps` may be empty by then.
 */
export function runnable(
  store: Store,
  taskId: string,
  steps: readonly FinallyStep[] = [],
): boolean {
  const task = store.getTask(taskId);
  if (!task) return false;
  if (TERMINAL_STATUSES.includes(task.status)) {
    // `ofs start` asks it of a finished task until it owes nothing (`Store.settleEnds`), so it
    // reads the few event types that decide it and not the task's whole log.
    // A task with no factory digest in its log ended before digests: it owes no step. One with
    // a digest may owe them; the run decides, under the factory's files as they are then.
    return (
      endOwes(store.eventsOf(taskId, FINALLY_LOG_TYPES), steps) &&
      factoryState(store, taskId).digest !== undefined
    );
  }
  if (
    task.status === "waiting_gate" &&
    store.listGates({ taskId, status: "open" }).length > 0
  ) {
    return false;
  }
  return waitLeft(store, task) === undefined;
}

/** Waits for a free slot (machine limit and factory share), after the tasks that go first. */
async function acquireSlot(
  runtime: Runtime,
  factory: RegisteredFactory,
  taskId: string,
  hooks: RunHooks = {},
): Promise<WaitedSlot | undefined> {
  const asker = new SlotAsker(runtime.machine);
  try {
    return await askForSlot(runtime, asker, { factory, taskId }, hooks);
  } finally {
    asker.end();
  }
}

/** Asks at every poll interval until there is a slot, or the run is stopped. */
async function askForSlot(
  runtime: Runtime,
  asker: SlotAsker,
  { factory, taskId }: { factory: RegisteredFactory; taskId: string },
  hooks: RunHooks,
): Promise<WaitedSlot | undefined> {
  const store = runtime.store(factory);
  let told = false;
  for (;;) {
    const { limits } = runtime.config();
    const request = slotRequestOf(factory, store, taskId, limits);
    const { share } = request;
    const held = asker.tryAcquire(request);
    if (held) return held;
    if (hooks.signal?.aborted) return undefined;
    if (!told) {
      told = true;
      const busy = runtime.machine.slots();
      const limit = `${limits.parallelRuns} at a time${share !== undefined ? `, ${share} for ${factory.name}` : ""}`;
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
  const steps = finallySteps(prepared.effective);
  let seq = since;
  let followed = false;
  let told = false;
  if (!store.getTask(taskId)) throw new UnknownTaskError(taskId);
  for (;;) {
    seq = emitNew(store, taskId, seq, hooks.onEvent);
    // A command stage that waits to be run again holds no run slot, and neither does a task whose
    // agent is at its usage limit: this process waits for the recorded time with nothing
    // acquired, and says so once (docs/cli.md).
    if (await waitForRetry(runtime, store, taskId, hooks, told)) {
      told = true;
      continue;
    }
    if (!runnable(store, taskId, steps) || hooks.signal?.aborted)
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
    // Before the wait for a slot: a title takes none.
    runtime.writeTitle(entry, taskId, prepared);
    const slot = await acquireSlot(runtime, entry, taskId, hooks);
    if (!slot) return outcome(store, entry, taskId, followed);
    const unsubscribe = prepared.onStep((info) => {
      if (info.taskId === taskId)
        seq = emitNew(store, taskId, seq, hooks.onEvent);
    });
    try {
      await prepared.executor.run(taskId, {
        actor: hooks.actor,
        slotWaitedMs: slot.waitedMs,
      });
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
    // A run that ended in such a wait is not the end of this call: the loop waits for that time
    // (holding nothing) and goes on then.
    if (!leaseHeld(store, taskId) && !waitsForRetry(store, taskId))
      return outcome(store, entry, taskId, followed);
  }
}

/** Whether the task waits for a time that has not come. */
function waitsForRetry(store: Store, taskId: string): boolean {
  const task = store.getTask(taskId);
  return task !== undefined && waitLeft(store, task) !== undefined;
}

/** What `ofs run` says once when its task waits: for a limit of its agent, or for a command's next run. */
function waitMessage(store: Store, task: TaskRecord, left: number): string {
  const limited = limitWaitOf(store, task);
  if (limited !== undefined)
    return `task ${task.id} waits: ${limitWords(store, limited)}`;
  const due = new Date(store.now() + left).toISOString();
  return `task ${task.id} waits for the next run of its command stage, due at ${due} (in ${Math.ceil(left / 1000)}s)`;
}

/**
 * Waits one poll interval while the task waits for the next run of a command stage or for its
 * agent's usage limit, and returns true when it did (the caller looks again). No run slot and no
 * lease is held meanwhile, so other tasks of the factory keep running and `ofs cancel` takes
 * effect at once (decision 275).
 */
async function waitForRetry(
  runtime: Runtime,
  store: Store,
  taskId: string,
  hooks: RunHooks,
  told: boolean,
): Promise<boolean> {
  const task = store.getTask(taskId);
  if (!task) return false;
  const left = waitLeft(store, task);
  if (left === undefined || hooks.signal?.aborted) return false;
  if (!told) hooks.onRetryWait?.(waitMessage(store, task, left));
  await sleep(Math.min(runtime.pollMs, left), hooks.signal).done;
  return true;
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
