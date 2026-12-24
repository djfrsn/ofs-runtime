/**
 * Payloads of the events of agent turns: sessions, permissions, and the outputs and checks a
 * stage's turns end with (`docs/events.md`).
 */
import type { TurnKind } from "../../model/types.js";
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
  "permission.decided": {
    tool: string;
    toolKind: string;
    command?: string;
    decision: "allowed" | "denied";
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
