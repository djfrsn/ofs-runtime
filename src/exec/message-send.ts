/**
 * Writing a message to a running task (`ofs say`). Only `src/runtime/task-commands.ts` imports this
 * module, for a person (`human.ts`) and for a delegate given the command: no agent-facing
 * interface may reach it. Whom a message is for, and which task takes one, is in
 * `message-rule.ts`; what becomes of it is in `message-log.ts` and the executor.
 */
import { noteActor } from "./actor.js";
import { UnknownTaskError } from "./errors.js";
import { newEvent, type PayloadMap } from "./events.js";
import { rootRunId } from "./ids.js";
import { InterventionError, type Who } from "./interventions.js";
import { type Conversation, recipientOf } from "./message-rule.js";
import type { MessageWay } from "./events/message.js";
import type { Store } from "./store.js";

/** A message as it was logged. */
export interface WrittenMessage extends Conversation {
  /** The id of its `message.sent`. */
  id: string;
  at: string;
}

/** What is sent: the words, the worker they are for when one is named, and the way when one is chosen. */
export interface Message {
  to?: string;
  text: string;
  way?: MessageWay;
}

/**
 * Logs the message. It goes into the worker's running turn where its agent can take it, else out
 * with the worker's next prompt; one sent `after-turn` always goes the second way. The caller has checked who sends it, and that a worker named in
 * `to` is one of the factory's.
 */
export function writeMessage(
  store: Store,
  taskId: string,
  message: Message,
  who: Who,
): WrittenMessage {
  if (message.text.trim() === "")
    throw new InterventionError("a message needs words");
  return store.transaction(() => {
    const task = store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    const conversation = recipientOf(store, task, message.to);
    if ("refused" in conversation)
      throw new InterventionError(conversation.refused);
    const payload: PayloadMap["message.sent"] = {
      to: conversation.worker,
      sessionKey: conversation.sessionKey,
      text: message.text,
      by: who.by,
      channel: who.channel ?? "api",
    };
    if (message.way !== undefined) payload.way = message.way;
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
