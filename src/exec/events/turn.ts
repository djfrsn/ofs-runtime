/**
 * Payloads of the events of agent turns: sessions, permissions, and the outputs and checks a
 * stage's turns end with (`docs/events.md`).
 */
import type { TurnKind } from "../../model/types.js";
import type { Actor } from "../actor.js";
import type {
  CheckRanPayload,
  OutputAcceptedPayload,
  TextRef,
  TurnTimesPayload,
  Usage,
} from "../event-payloads.js";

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
  } & TurnTimesPayload;
  /**
   * A later record of the model a completed turn ran on (`ofs correct-models`). The turn's own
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
