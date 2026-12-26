/**
 * Whom a message to a task is for, and why a task takes none: the rule of `ofs say`, apart from the
 * write. `message-send.ts` holds a message to it and the control room's server asks it, so the
 * page and the command cannot disagree. Nothing here writes.
 */
import { visitSessionKey, workerSessionKey } from "./ids.js";
import { TERMINAL_STATUSES, type Store, type TaskRecord } from "./store.js";

/** The worker a message is for, and the conversation it has or would have next. */
export interface Conversation {
  worker: string;
  sessionKey: string;
}

/**
 * The conversation of the agent stage the task entered last, or of the one `worker` was given
 * last. A visit with a conversation of its own is meant only until it ends. Undefined when no
 * such stage was entered yet.
 */
export function lastConversation(
  store: Store,
  taskId: string,
  worker?: string,
): Conversation | undefined {
  let found: Conversation | undefined;
  let open: { stage: string; visit: number } | undefined;
  for (const event of store.eventsOf(taskId, [
    "stage.started",
    "stage.ended",
  ])) {
    const { stage } = event;
    const { visit } = event.payload;
    if (stage === undefined) continue;
    if (event.type === "stage.ended") {
      if (found && open?.stage === stage && open.visit === visit)
        found.sessionKey = workerSessionKey(taskId, found.worker);
      continue;
    }
    // A command stage and a nested scope open no conversation.
    if (event.payload.session === undefined || event.worker === undefined)
      continue;
    if (worker !== undefined && event.worker !== worker) continue;
    open = { stage, visit };
    found = {
      worker: event.worker,
      sessionKey:
        event.payload.session === "fresh"
          ? visitSessionKey(taskId, event.worker, open)
          : workerSessionKey(taskId, event.worker),
    };
  }
  return found;
}

/**
 * The conversation a message to `to`, or without it to the worker of the agent stage the task
 * entered last, would go to now; or, in a sentence, why the task takes no such message.
 */
export function recipientOf(
  store: Store,
  task: Pick<TaskRecord, "id" | "status">,
  to?: string,
): Conversation | { refused: string } {
  if (TERMINAL_STATUSES.includes(task.status))
    return {
      refused: `task ${task.id} is already ${task.status}: only a task that has not ended takes a message; ${task.status === "cancelled" ? `it goes on with: ofs retry ${task.id}` : `open it again with: ofs reopen ${task.id} --reason "<why>"`}`,
    };
  const last = lastConversation(store, task.id, to);
  if (last !== undefined) return last;
  if (to !== undefined)
    return { worker: to, sessionKey: workerSessionKey(task.id, to) };
  return {
    refused: `no agent has started a stage of task ${task.id} yet: name the worker the message is for with --to <worker>`,
  };
}
