/**
 * What `ofs cancel`, `ofs retry`, `ofs pause`, `ofs stop <task>`, the end of a pause by `ofs resume`
 * and `ofs say` do once it is settled who gives the command: a person (`human.ts`) or a delegate given it (`delegate-commands.ts`). Nothing else imports this
 * module, and nothing here checks who acts. `ofs resolve <task>` has its own (`resolve.ts`).
 */
import type { FinallyStep } from "../exec/finally-steps.js";
import {
  cancelTask as writeCancel,
  retryTask as writeRetry,
  type Who,
} from "../exec/interventions.js";
import { hasNoTurnAhead } from "../exec/message-ahead.js";
import { lastConversation } from "../exec/message-rule.js";
import {
  writeMessage,
  type Message,
  type WrittenMessage,
} from "../exec/message-send.js";
import { taskFactory } from "../exec/factory-copy.js";
import {
  pauseTask as writePause,
  resumeTask as writeResume,
  type Pausing,
} from "../exec/pause-write.js";
import { runFinallyForTask } from "./finally.js";
import { holding } from "./holding.js";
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
    const config = runtime.config();
    const run: Parameters<typeof runFinallyForTask>[3] = {
      commands: { parent: runtime.env, pass: config.commands.env.pass },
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

export type PauseOptions = Pick<Pausing, "how" | "note" | "cutCommand">;

/** The task after `ofs pause` or `ofs stop <task>`. */
export interface PausedTask {
  task: TaskSummary;
  /** False when it was paused already, and nothing was written. */
  changed: boolean;
}

/**
 * Pauses the task, or stops it (`src/exec/pause-write.ts`). Whichever process has its running step reads
 * the pause from the store, so this one waits for nothing.
 */
export function pauseLocated(
  { entry, store, task }: FoundTask,
  { how, note, cutCommand }: PauseOptions,
  who: Who,
): PausedTask {
  const { changed } = writePause(store, task.id, {
    ...who,
    how,
    note,
    cutCommand,
  });
  return {
    task: taskSummary(entry, store.getTask(task.id) ?? task, store),
    changed,
  };
}

/** Lets a paused or stopped task go on from where it is. */
export function resumeLocated(
  { entry, store, task }: FoundTask,
  { note }: { note?: string },
  who: Who,
): TaskSummary {
  writeResume(store, task.id, { ...who, note });
  return taskSummary(entry, store.getTask(task.id) ?? task, store);
}

/** A message sent to a task's worker, and the task. */
export interface SentMessage extends WrittenMessage {
  task: TaskSummary;
  /** The task gives that worker no turn any more, so nobody reads it unless the task is opened again. */
  noTurnAhead?: true;
}

/**
 * Sends words to a worker of a running task: `to`, or else the worker of the agent stage the task
 * entered last. They go into that worker's running turn, or out with its next prompt, as
 * `writeMessage` says.
 */
export async function sendLocated(
  { entry, store, task }: FoundTask,
  message: Message,
  who: Who,
): Promise<SentMessage> {
  const { to } = message;
  // A worker that has not worked on the task yet is looked up in the task's factory, so that a
  // misspelled name is refused instead of logged as a message nobody will ever get.
  if (to !== undefined && lastConversation(store, task.id, to) === undefined) {
    const { factory } = taskFactory(store, task.id, entry.path);
    const workers = Object.keys(factory.workers);
    if (!workers.includes(to))
      throw new LookupError(
        `factory ${entry.name} has no worker ${JSON.stringify(to)}; its workers: ${workers.join(", ")}`,
      );
  }
  const written = writeMessage(store, task.id, message, who);
  return {
    ...written,
    task: taskSummary(entry, store.getTask(task.id) ?? task, store),
    ...(hasNoTurnAhead(store, task.id, written.worker) && {
      noTurnAhead: true,
    }),
  };
}
