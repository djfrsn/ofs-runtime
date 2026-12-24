/**
 * Writing a message to a running task (`ofs say`). Only `src/runtime/task-commands.ts` imports this
 * module, for a person (`human.ts`) and for a delegate given the command: no agent-facing
 * interface may reach it. What becomes of a message is in `message-log.ts` and the executor.
 */
import { noteActor } from "./actor.js";
import { UnknownTaskError } from "./errors.js";
import { newEvent, type PayloadMap } from "./events.js";
import { rootRunId, visitSessionKey, workerSessionKey } from "./ids.js";
import { InterventionError, type Who } from "./interventions.js";
import { TERMINAL_STATUSES, type Store } from "./store.js";

/** The worker a message is for, and the conversation it has or would have next. */
interface Conversation {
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

/** Throws when the task is unknown or has ended. */
function assertInFlight(store: Store, taskId: string): void {
  const task = store.getTask(taskId);
  if (!task) throw new UnknownTaskError(taskId);
  if (TERMINAL_STATUSES.includes(task.status))
    throw new InterventionError(
      `task ${taskId} is already ${task.status}: only a task that has not ended takes a message`,
    );
}

/** A message as it was logged. */
export interface WrittenMessage extends Conversation {
  /** The id of its `message.sent`. */
  id: string;
  at: string;
}

/**
 * Logs the message. It goes out with the worker's next prompt. The caller has checked who sends
 * it, and that a worker named in `to` is one of the factory's.
 */
export function writeMessage(
  store: Store,
  taskId: string,
  message: { to?: string; text: string },
  who: Who,
): WrittenMessage {
  if (message.text.trim() === "")
    throw new InterventionError("a message needs words");
  return store.transaction(() => {
    assertInFlight(store, taskId);
    const { to } = message;
    const conversation =
      lastConversation(store, taskId, to) ??
      (to === undefined
        ? undefined
        : { worker: to, sessionKey: workerSessionKey(taskId, to) });
    if (conversation === undefined)
      throw new InterventionError(
        `no agent has started a stage of task ${taskId} yet: name the worker the message is for with --to <worker>`,
      );
    const payload: PayloadMap["message.sent"] = {
      to: conversation.worker,
      sessionKey: conversation.sessionKey,
      text: message.text,
      by: who.by,
      channel: who.channel ?? "api",
    };
    if (who.interactive !== undefined) payload.interactive = who.interactive;
    noteActor(payload, who.actor);
    Object.assign(payload, who.delegated);
    const [event] = store.append(taskId, [newEvent("message.sent", payload)], {
      runId: rootRunId(taskId),
      worker: conversation.worker,
    });
    if (event === undefined) throw new Error("the message was not logged");
    return { ...conversation, id: event.id, at: event.time };
  });
}
