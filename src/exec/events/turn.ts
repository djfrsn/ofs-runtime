/**
 * Payloads of the events of agent turns: sessions, permissions, and the outputs and checks a
 * stage's turns end with (`docs/events.md`).
 */
import type { LimitWindow, TurnKind } from "../../model/types.js";
import type { Actor } from "../actor.js";
import type {
  CheckRanPayload,
  OutputAcceptedPayload,
  TextRef,
  TurnTimesPayload,
  Usage,
} from "../event-payloads.js";
import type { ConversationPayload } from "../results.js";

export interface TurnPayloadMap {
  // --- agent turns -------------------------------------------------------------
  "session.started": {
    sessionKey: string;
    sessionId: string | null;
    replayed: boolean;
  };
  "session.resumed": { sessionKey: string; sessionId: string | null };
  "turn.completed": {
    kind: TurnKind;
    sessionKey: string;
    attempt: number;
    visit?: number;
    gate?: string;
    afterGate?: string;
    prompt: TextRef;
    reply: TextRef;
    toolCalls: number;
    usage?: Usage;
    stopReason?: string;
    /** The windows of the agent's usage limit as it last reported them; absent when it reports none. */
    limits?: LimitWindow[];
    /**
     * What each call was given and what came back, the thinking and the to-do list. Absent in a log
     * from before they were kept, and for a driver that keeps none.
     */
    conversation?: ConversationPayload;
  } & TurnTimesPayload;
  /**
   * The turn's agent has reached a usage limit, so the task waits and uses no attempt
   * (docs/execution.md, "An agent at its usage limit"). It ends the turn that `turn.started` began.
   */
  "turn.limited": {
    kind: TurnKind;
    sessionKey: string;
    /** The agent's name in the factory: `claude-code`. */
    harness: string;
    /** Whose limit it is, the same for every turn that counts against it (`AgentDriver.limitKey`). */
    agent: string;
    /** Which limit, in words: `weekly limit`. */
    what: string;
    /** ISO time at which the agent said it resets; absent when it did not say. */
    resetsAt?: string;
    /** ISO time of the next try, as it was then; the row all tasks share says it now. */
    dueAt: string;
    /** True: the agent refused this turn. False: it was not asked, because it had refused another. */
    refused: boolean;
    /** What the agent said when it refused. */
    message?: string;
    /** For a review that waits: the agents of its other reviewers, at a limit too. The first that is free goes on. */
    others?: { harness: string; agent: string; what: string }[];
  };
  /**
   * A later record of the model a completed turn ran on (`scripts/correct-models.mjs`). The turn's own
   * event stays as it is; a reader of the turn's model for a number takes the last correction.
   */
  "turn.corrected": {
    /** The id of the turn's `turn.completed`, in the same task. */
    turn: string;
    /** That event's `seq`: the number `ofs log` prints before the turn's line. */
    seq: number;
    /** The exact model version the turn ran on. */
    model: string;
    /** Where that is known from, in words. */
    source: string;
    /** Who added the correction. */
    actor: Actor;
  };
  "permission.decided": {
    tool: string;
    toolKind: string;
    command?: string;
    decision: "allowed" | "denied";
    /** Why, in the words of the rule or of the default. Absent in a log written before it was recorded. */
    reason?: string;
    /**
     * What decided: `policy:<n>`, the n-th rule of the policy in force from 1; `turn`, the rules
     * of the turn's kind; `saved-output`, a read of what the session's own harness saved. Absent
     * when no rule decided (the policy's default applied), and where `reason` is absent.
     */
    rule?: string;
    /** When the policy answered (ISO 8601); the event's own `time` is when it was appended. */
    decidedAt?: string;
  };
  "output.rejected": {
    visit: number;
    attempt: number;
    reason: string;
    /**
     * Set when a delivery sends the task back (`x-ofs.deliver.rework`): the stage it goes to, and
     * `targetMoved` when that starts a round the target caused (`target-round.ts`).
     */
    rework?: { to: string; targetMoved?: true };
  };
  "output.accepted": OutputAcceptedPayload;
  "check.ran": CheckRanPayload;
}
