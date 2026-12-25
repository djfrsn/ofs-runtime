/** `@tool` and `@tool-ends <kind> <command-or-path>` of the scripted agent in `mock-agent.ts`. */
import { randomUUID } from "node:crypto";
import type {
  AgentContext,
  SessionUpdate,
  ToolCall,
} from "@agentclientprotocol/sdk";
import { z } from "zod";

/** The kinds of ACP a test asks for. */
const kindSchema = z.enum([
  "read",
  "edit",
  "delete",
  "move",
  "search",
  "execute",
  "think",
  "fetch",
  "other",
]);

/**
 * Reports a tool call, asks permission for it, and replies ALLOWED or DENIED; `endsOnRefusal`: a
 * refusal is followed by nothing.
 */
export async function askTool(
  client: AgentContext,
  sessionId: string,
  [kind = "other", ...target]: string[],
  endsOnRefusal = false,
): Promise<void> {
  const update = (u: SessionUpdate) =>
    client.notify("session/update", { sessionId, update: u });
  const words = target.join(" ");
  // Only `@tool-ends` has line breaks: in the path of a `@tool` on Windows, `\n` starts a name.
  const arg = endsOnRefusal ? words.replaceAll("\\n", "\n") : words;
  const toolCallId = randomUUID();
  const rawInput = kind === "execute" ? { command: arg } : { file_path: arg };
  const call: ToolCall = {
    toolCallId,
    title: `${kind} ${arg}`,
    kind: kindSchema.parse(kind),
    rawInput,
  };
  await update({ sessionUpdate: "tool_call", ...call, status: "pending" });
  const { outcome } = await client.request("session/request_permission", {
    sessionId,
    toolCall: call,
    options: [
      { optionId: "yes-always", name: "Always", kind: "allow_always" },
      { optionId: "yes", name: "Allow", kind: "allow_once" },
      { optionId: "no", name: "Deny", kind: "reject_once" },
    ],
  });
  const chosen =
    outcome.outcome === "selected" ? outcome.optionId : "cancelled";
  const allowed = chosen === "yes";
  await update({
    sessionUpdate: "tool_call_update",
    toolCallId,
    status: allowed ? "completed" : "failed",
  });
  if (endsOnRefusal && !allowed) return;
  await update({
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text: allowed ? "ALLOWED" : `DENIED(${chosen})` },
  });
}
