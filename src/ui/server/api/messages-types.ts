/** The answer of `GET /api/task/<id>/messages` (`messages.ts`). */
import type { MessageWay } from "../../../exec/events/message.js";

/** A message that was sent to a worker of the task (`message.sent`). */
export interface TaskMessageView {
  id: string;
  /** The worker it was sent to. */
  to: string;
  /** The exact words. */
  text: string;
  sentAt: string;
  /** The way the sender chose; absent when they chose none, which means `into-turn`. */
  way?: MessageWay;
  /** Who sent it: the name the event has, a delegate with the person it acted for. */
  from: string;
  /**
   * When the agent took it into a running turn (`duringTurn`), else when the turn whose prompt
   * carried it ended; absent while no completed turn did.
   */
  deliveredAt?: string;
  /** It reached the agent while a turn was running. */
  duringTurn?: true;
  /**
   * The agent has it in the turn that runs now, from its prompt or taken since. The turn has not
   * ended, so it is not delivered yet: when the turn is lost, it goes with the next prompt.
   */
  inTurn?: true;
  /**
   * It waits, and the task gives its worker no turn any more: nobody reads it unless it is opened
   * again at that worker's stage.
   */
  noTurnAhead?: true;
  /**
   * What became of it, always given by this server: it waits for a completed turn to carry it
   * (`inTurn` too), one did, or the task ended first. A task that is retried makes the last one
   * `waiting` again.
   */
  state?: "waiting" | "delivered" | "never-delivered";
}

/** A worker of the task's blueprint. */
export interface TaskWorkerView {
  name: string;
  /** The stages its agent works in, in the blueprint's order: none that is a command. */
  stages: string[];
  /**
   * The agent of its last turn, or, before its first one, the agent this machine gives it now, by
   * its name in the factory's files. Absent when neither names one.
   */
  adapter?: string;
  /**
   * The everyday name of the model its last turn ran on, or, before its first one, of the model
   * this machine gives it now. A worker that reviews may get another of its role's candidates.
   * Absent when neither names a model: the agent then uses its own default.
   */
  model?: string;
  /** `working`: a turn of it runs now. `idle`: it had a turn, and none runs. */
  state: "working" | "idle" | "not-started";
  /** Of an idle worker: when its last turn ended, or began when that turn never completed. */
  lastWorkedAt?: string;
  /**
   * The runtime can hand its agent a message inside a turn (docs/harness.md, "A message during a
   * turn"). An older version of the agent may still not take it; the message then waits.
   */
  takesMessageInTurn: boolean;
}

export interface TaskMessagesResponse {
  /** Oldest first. */
  messages: TaskMessageView[];
  /**
   * The worker a message sent now would go to, by the rule of `ofs say`; or the sentence
   * `ofs say` refuses with.
   */
  reply: { to: string } | { refused: string };
  /**
   * The workers of the blueprint the task runs under, in its order. Absent when the runtime has no
   * copy of that blueprint it can read, as for a task of a version that kept none.
   */
  workers?: TaskWorkerView[];
}
