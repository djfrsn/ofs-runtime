/**
 * Taking a slot of the machine's queue around one command the runtime runs for a factory (a
 * check, a gate's `openIf`, a command stage). The wait happens inside the step, before the
 * command starts, so it is outside the command's timeout and uses no attempt: a step that is
 * never committed is simply done again by the next run (docs/execution.md).
 *
 * Both events are appended on their own, as `turn.started` is, so a task that waits says so
 * while it waits.
 */
import { newEvent, type EventContext } from "./events.js";
import type { CommandQueue, HeldSlot } from "./queue-types.js";
import type { Store } from "./store.js";

/** The command a slot is taken for. */
export interface QueuedCommand {
  /** The queue it belongs to, or undefined when it is not heavy and takes no slot. */
  queue: string | undefined;
  /** What waits: the check's name, `openIf <gate>`, or `command` for a command stage. */
  what: string;
  /** The command line, for the log and for `ofs doctor`. */
  command: string;
  visit?: number | undefined;
  attempt?: number | undefined;
}

/** Where the slot is taken: the queue, and the log the wait is written to. */
export interface SlotContext {
  /** The machine's queue; undefined when the caller runs with none (a test, an embedder). */
  queue: CommandQueue | undefined;
  store: Store;
  taskId: string;
  factoryId: string;
  /** The context the two events are written with (the stage, worker and run id). */
  context: EventContext;
}

/** What waits, as both events name it. */
interface WaitFacts {
  queue: string;
  what: string;
  visit?: number;
  attempt?: number;
}

function facts(command: QueuedCommand, queue: string): WaitFacts {
  const out: WaitFacts = { queue, what: command.what };
  if (command.visit !== undefined) out.visit = command.visit;
  if (command.attempt !== undefined) out.attempt = command.attempt;
  return out;
}

/**
 * Waits for a slot of the command's queue and returns it; the caller frees it however the command
 * ends. Undefined when the command is not heavy, or the caller has no queue: it runs at once.
 */
export async function takeSlot(
  ctx: SlotContext,
  command: QueuedCommand,
): Promise<HeldSlot | undefined> {
  const queue = command.queue;
  if (ctx.queue === undefined || queue === undefined) return undefined;
  let waited = false;
  const slot = await ctx.queue.take({
    queue,
    label: `${ctx.taskId} ${command.what}: ${command.command}`,
    factoryId: ctx.factoryId,
    taskId: ctx.taskId,
    onWaiting: (wait) => {
      waited = true;
      const payload = {
        ...facts(command, queue),
        limit: wait.limit,
        ahead: wait.ahead,
        command: command.command,
      };
      const event = newEvent(
        "slot.waiting",
        wait.longHold === undefined
          ? payload
          : { ...payload, longHold: wait.longHold },
      );
      ctx.store.append(ctx.taskId, [event], ctx.context);
    },
  });
  if (waited) {
    const taken = newEvent("slot.taken", {
      ...facts(command, queue),
      waitedMs: slot.waitedMs,
    });
    ctx.store.append(ctx.taskId, [taken], ctx.context);
  }
  return slot;
}

/**
 * Runs `step` with a slot already taken, and frees the slot if it throws. For a caller that frees
 * the slot itself when `step` returns (a command stage: the slot is taken before the command is
 * even logged as started), so that nothing in between can leave a slot behind.
 */
export function freeOnThrow<T>(slot: HeldSlot | undefined, step: () => T): T {
  try {
    return step();
  } catch (error) {
    slot?.release();
    throw error;
  }
}

/**
 * Runs `run` holding a slot of the command's queue, and frees the slot however `run` ends. A
 * command that is not heavy, or a caller with no queue, runs straight away.
 */
export async function runQueued<T>(
  ctx: SlotContext,
  command: QueuedCommand,
  run: () => Promise<T>,
): Promise<T> {
  const slot = await takeSlot(ctx, command);
  try {
    return await run();
  } finally {
    slot?.release();
  }
}
