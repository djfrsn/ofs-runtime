import { setTimeout as delay } from "node:timers/promises";
import type { AgentContext, SessionUpdate } from "@agentclientprotocol/sdk";

/** One update of `@tick`, a different kind each time: every kind is activity in a turn. */
function tickUpdate(i: number): SessionUpdate {
  switch (i % 5) {
    case 0:
      return {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: `tick ${i}` },
      };
    case 1:
      return {
        sessionUpdate: "agent_thought_chunk",
        content: { type: "text", text: `thinking ${i}` },
      };
    case 2:
      return {
        sessionUpdate: "tool_call",
        toolCallId: `tick-${i}`,
        title: `tick ${i}`,
        kind: "other",
        status: "pending",
      };
    case 3:
      return {
        sessionUpdate: "tool_call_update",
        toolCallId: `tick-${i - 1}`,
        status: "completed",
      };
    default:
      return { sessionUpdate: "plan", entries: [] };
  }
}

/** An agent that keeps working until it finishes or receives session/cancel. */
export async function ticks(
  client: AgentContext,
  sessionId: string,
  rest: string[],
  cancels: Map<string, () => void>,
): Promise<"end_turn" | "cancelled"> {
  const [count = "5", gap = "50"] = rest;
  const controller = new AbortController();
  const { signal } = controller;
  cancels.set(sessionId, () => controller.abort());
  try {
    for (let i = 0; i < Number(count); i += 1) {
      if (i > 0) await delay(Number(gap), undefined, { signal });
      await client.notify("session/update", {
        sessionId,
        update: tickUpdate(i),
      });
    }
    return signal.aborted ? "cancelled" : "end_turn";
  } catch (error) {
    if (signal.aborted && error instanceof Error && error.name === "AbortError")
      return "cancelled";
    throw error;
  } finally {
    cancels.delete(sessionId);
  }
}
