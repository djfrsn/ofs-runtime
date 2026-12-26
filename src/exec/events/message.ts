/** Payloads of the events of a person's messages to a running task (`docs/events.md`). */
import type { Actor } from "../actor.js";
import type { DelegatedFields } from "../event-payloads.js";

/**
 * How a message was sent: into the turn that runs, where the agent can take it, or held until the
 * worker's turn has ended.
 */
export type MessageWay = "into-turn" | "after-turn";

export interface MessagePayloadMap {
  // --- messages ----------------------------------------------------------------
  /**
   * A person, or a delegate of one, wrote to a worker of a running task (`ofs say`); the event's
   * id names the message.
   */
  "message.sent": DelegatedFields & {
    /** The worker it is for. */
    to: string;
    /** The conversation that worker had, or would have next, when it was sent. */
    sessionKey: string;
    /** The sender's exact words. */
    text: string;
    /** The way the sender chose; absent when they chose none, which means `into-turn`. */
    way?: MessageWay;
    by: string;
    channel: string;
    /** Whether the command ran in an interactive terminal (absent when not known). */
    interactive?: boolean;
    actor?: Actor;
  };
  /** The turn completed just before this event carried these messages, in its prompt or while it ran. */
  "message.delivered": {
    /** The ids of the `message.sent` events, in the order the agent got them. */
    messages: string[];
    sessionKey: string;
    /** When the agent took them into the turn that was running; absent when the prompt held them. */
    duringTurnAt?: string;
  };
}
