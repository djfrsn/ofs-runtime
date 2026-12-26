/**
 * One look of the runner's loop (`start.ts`): it reads every factory for the tasks that could run now,
 * has its triggers and other work looked at, and gives out the free slots.
 */
import { leaseHeld } from "../exec/lease.js";
import type { Store, TaskRecord } from "../exec/store.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import type { BesideTasks } from "./beside-tasks.js";
import { limitWarnings, runLimits } from "./factory-slots.js";
import { taskFinallySteps } from "./finally.js";
import {
  giveSlots,
  type QueueSide,
  type Ready,
  type SlotLoop,
} from "./give-slots.js";
import { type Desk, QueueDesk } from "./queue-desk.js";
import type { brokenFactories } from "./set-aside.js";
import { whyNot, type WhyNot } from "./why-not.js";

/**
 * Tasks a runner should run now, in creation order: queued, answered and interrupted
 * ones, those whose wait for a command stage (`x-ofs.run.retry`) or a limit is over, and finished
 * ones whose `x-ofs.finally` steps a dead process left unfinished. A task waiting for a due time
 * that has not come is not one: `whyNot` says so, and the loop looks again at the next poll. A
 * finished task found to owe nothing is settled in the store: no runner reads it again.
 */
function runnableTasks(
  store: Store,
  held: (task: TaskRecord) => WhyNot | undefined,
): TaskRecord[] {
  const out: TaskRecord[] = [];
  const settled: string[] = [];
  // Read before the tasks: an end written after this is not settled by this look.
  const seq = store.maxSeq();
  for (const task of store.tasksToLookAt()) {
    const { is } = whyNot(store, task.id, {
      steps: () => taskFinallySteps(store, task.id),
      runner: () => held(task),
    });
    if (is === "ready") out.push(task);
    // Not while a runner still has it, which may have steps of the end to record.
    else if (
      is === "finished" &&
      held(task) === undefined &&
      !leaseHeld(store, task.id)
    )
      settled.push(task.id);
  }
  try {
    if (settled.length > 0) store.settleEnds(settled, seq);
  } catch {
    // Another process holds the store: the next look finds the same tasks and settles them.
  }
  return out;
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** What a look asks of the loop. */
interface Looks
  extends Omit<SlotLoop, "bench" | "config" | "limits" | "queue">,
    Pick<QueueSide, "holds" | "holdMs" | "log"> {
  beside: BesideTasks;
  broken: ReturnType<typeof brokenFactories>;
}

/**
 * The tasks of the factory that could run now, with its open store; undefined when it cannot be
 * used. Its triggers and other work are looked at too.
 */
async function readyOf(
  { runtime, beside, broken, held }: Looks,
  config: MachineConfig,
  entry: RegisteredFactory,
): Promise<{ desk: Desk; tasks: Ready[] } | undefined> {
  let store: Store;
  try {
    store = runtime.store(entry);
  } catch (error) {
    broken.skip(entry, messageOf(error));
    return undefined;
  }
  // What it queues is picked up below, within the same limits as every other task.
  await beside.look(entry, store, config);
  const tasks = runnableTasks(store, (task) => held(entry, task));
  return {
    desk: { entry, store },
    tasks: tasks.map((task) => ({ entry, store, task })),
  };
}

/** What a look found: the tasks that could run, and how many of them and of the queues wait for a slot. */
interface Looked {
  ready: Ready[];
  pending: number;
}

/** Gives the function that looks once. It keeps what the looks of one runner share. */
export function looks(on: Looks): () => Promise<Looked> {
  const { runtime, broken, beside, holds, holdMs, log, stop } = on;
  const { bench } = beside;
  const queue: QueueSide = {
    desk: new QueueDesk(runtime),
    holds,
    holdMs,
    log,
    fetch: (at, config, atOnce) => beside.fetch(at, config, atOnce),
    fetched: new Set(),
  };
  const storeOf = (entry: RegisteredFactory) => runtime.store(entry);
  /** The numbers of slots that do not hold as they are written, each said once. */
  const warned = new Set<string>();
  return async () => {
    const config = runtime.config();
    for (const line of limitWarnings(config, storeOf)) {
      if (!warned.has(line)) log(`warning: ${line}`);
      warned.add(line);
    }
    // Every factory is read before a slot is given: a task that goes first may be of any.
    const ready: Ready[] = [];
    const desks: Desk[] = [];
    for (const entry of config.factories) {
      if (stop.aborted) break;
      if (broken.skipped(entry)) continue;
      const of = await readyOf(on, config, entry);
      if (of === undefined) continue;
      desks.push(of.desk);
      ready.push(...of.tasks);
    }
    const limits = runLimits(config, storeOf);
    bench.first(config, limits);
    const pending = await giveSlots(desks, ready, {
      ...on,
      bench,
      queue,
      config,
      limits,
    });
    bench.rest(limits);
    return { ready, pending };
  };
}
