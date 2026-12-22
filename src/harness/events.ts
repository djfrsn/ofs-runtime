import type { ToolCallRecord } from "../model/types.js";

/**
 * Transcript events. The driver reports them through its optional `onEvent` callback.
 * They never carry environment values or credentials.
 */
export type HarnessEvent =
  | {
      type: "session";
      sessionKey: string;
      adapter: string;
      sessionId: string;
      action: "new" | "load" | "reuse";
    }
  | {
      type: "load-failed";
      sessionKey: string;
      adapter: string;
      sessionId: string;
      message: string;
    }
  | {
      type: "config";
      sessionKey: string;
      setting: "model" | "reasoningLevel" | "mode";
      requested: string;
      selected: string;
      via: "configOption" | "env";
    }
  | { type: "text"; sessionKey: string; text: string }
  | {
      type: "tool-call";
      sessionKey: string;
      toolCallId: string;
      record: ToolCallRecord;
    }
  | {
      type: "permission";
      sessionKey: string;
      toolCallId: string;
      kind: string;
      title: string;
      command?: string;
      decision: "allowed" | "denied";
      reason: string;
    }
  | {
      type: "usage";
      sessionKey: string;
      inputTokens?: number;
      outputTokens?: number;
      /** Cost as the adapter reported it (may be cumulative for the agent process). */
      reportedCostUsd?: number;
      /** What the runtime estimated this turn cost, when the adapter reported no cost. */
      estimatedCostUsd?: number;
    };

export type HarnessEventListener = (event: HarnessEvent) => void;
