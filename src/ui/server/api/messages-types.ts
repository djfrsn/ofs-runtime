/** The answer of `GET /api/task/<id>/messages` (`messages.ts`). */

/** A message that was sent to a worker of the task (`message.sent`). */
export interface TaskMessageView {
  id: string;
  /** The worker it was sent to. */
  to: string;
  /** The exact words. */
  text: string;
  sentAt: string;
  /** Who sent it: the name the event has, a delegate with the person it acted for. */
  from: string;
  /**
   * When the agent took it into a running turn (`duringTurn`), else when the turn whose prompt
   * carried it ended; absent while no completed turn did.
   */
  deliveredAt?: string;
  /** It reached the agent while a turn was running. */
  duringTurn?: true;
}

export interface TaskMessagesResponse {
  /** Oldest first. */
  messages: TaskMessageView[];
  /**
   * The worker a message sent now would go to, by the rule of `ofs say`; or the sentence
   * `ofs say` refuses with.
   */
  reply: { to: string } | { refused: string };
}
