/**
 * What `ofs cancel`, `ofs retry` and `ofs say` do once it is settled who gives the command: a
 * person (`human.ts`) or a delegate given it (`delegate-commands.ts`). Nothing else imports this
 * module, and nothing here checks who acts. `ofs resolve <task>` has its own (`resolve.ts`).
 */
import { randomUUID } from "node:crypto";
import type { FinallyStep } from "../exec/finally-steps.js";
import {
  cancelTask as writeCancel,
  retryTask as writeRetry,
  type Who,
} from "../exec/interventions.js";
import type { Store } from "../exec/store.js";
import { lastConversation } from "../exec/message-rule.js";
import { writeMessage, type WrittenMessage } from "../exec/message-send.js";
import { runFinallyForTask, underOwnFactory } from "./finally.js";
import {
  LookupError,
  taskSummary,
  type locateTask,
  type TaskSummary,
} from "./records.js";
import type { Runtime } from "./runtime.js";

/** A task that was looked up, with its factory and its store. */
export type FoundTask = ReturnType<typeof locateTask>;

export interface CancelOptions {
  reason?: string;
  /** Called before each `x-ofs.finally` step this process runs. */
  onFinallyStep?: (step: FinallyStep) => void;
}

/** How long the lease of a command that runs an end's steps lasts when its process dies. */
const LEASE_MS = 60_000;

/**
 * Runs `work` while this process holds the task, so that no runner takes a task up again that was
 * retried while the steps of its end still run. Does nothing when a live runner holds it.
 */
async function holding(
  store: Store,
  taskId: string,
  work: () => Promise<void>,
): Promise<void> {
  const owner = randomUUID();
  if (!store.acquireLease(taskId, owner, LEASE_MS).ok) return;
  const renewing = setInterval(() => {
    try {
      store.renewLease(taskId, owner, LEASE_MS);
    } catch {
      // The store may be busy; the lease lasts for two more of these.
    }
  }, LEASE_MS / 3);
  try {
    await work();
  } finally {
    clearInterval(renewing);
    store.releaseLease(taskId, owner);
  }
}

/**
 * Cancels a task that has not finished, then runs the factory's `x-ofs.finally` steps unless a
 * live runner holds the task, in which case that runner runs them when it stops. The command
 * therefore takes as long as the steps do (docs/cli.md).
 */
export async function cancelLocated(
  runtime: Runtime,
  { entry, store, task }: FoundTask,
  { reason, onFinallyStep }: CancelOptions,
  who: Who,
): Promise<TaskSummary> {
  const taskId = task.id;
  writeCancel(store, taskId, reason === undefined ? who : { ...who, reason });
  await holding(store, taskId, async () => {
    if (!(await underOwnFactory(runtime, entry, store, taskId))) return;
    const config = runtime.config();
    const run: Parameters<typeof runFinallyForTask>[3] = {
      commands: { parent: runtime.env, pass: config.commands.env.pass },
      // The steps of the task's own source: a branch task's commit (415).
      root: (await runtime.source(entry, taskId, { withState: false })).root,
    };
    if (onFinallyStep !== undefined) run.onStep = onFinallyStep;
    await runFinallyForTask(entry, store, taskId, run);
  });
  return taskSummary(entry, store.getTask(taskId) ?? task, store);
}

/** Makes a failed or cancelled task runnable again from the step it ended at. */
export function retryLocated(
  { entry, store, task }: FoundTask,
  { note }: { note?: string },
  who: Who,
): TaskSummary {
  writeRetry(store, task.id, note === undefined ? who : { ...who, note });
  return taskSummary(entry, store.getTask(task.id) ?? task, store);
}

/** What `ofs say` sends: the words, and the worker they are for when one is named. */
export interface Message {
  to?: string;
  text: string;
}

/** A message sent to a task's worker, and the task. */
export interface SentMessage extends WrittenMessage {
  task: TaskSummary;
}

/**
 * Sends words to a worker of a running task: `to`, or else the worker of the agent stage the task
 * entered last. They go into that worker's running turn, or out with its next prompt.
 */
export async function sendLocated(
  runtime: Runtime,
  { entry, store, task }: FoundTask,
  message: Message,
  who: Who,
): Promise<SentMessage> {
  const { to } = message;
  // A worker that has not worked on the task yet is looked up in the factory's files, so that a
  // misspelled name is refused instead of logged as a message nobody will ever get.
  if (to !== undefined && lastConversation(store, task.id, to) === undefined) {
    const source = await runtime.source(entry, task.id);
    const { effective } = await runtime.prepare(entry, source);
    const workers = Object.keys(effective.workers);
    if (!workers.includes(to))
      throw new LookupError(
        `factory ${entry.name} has no worker ${JSON.stringify(to)}; its workers: ${workers.join(", ")}`,
      );
  }
  const written = writeMessage(store, task.id, message, who);
  return {
    ...written,
    task: taskSummary(entry, store.getTask(task.id) ?? task, store),
  };
}
