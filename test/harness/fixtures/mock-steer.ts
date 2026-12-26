/**
 * `_session/steering` of the scripted agent in `mock-agent.ts`: a message into a turn that runs,
 * as Claude Code, Codex and OpenCode take one. `@steered <when> [<kind> <path>]` is a turn that
 * waits for it, where `<when>` is what the agent is doing as it arrives:
 *
 *   tool        a tool call runs: the message is taken in when the call ends
 *   after       the reply is written and no tool call is left: it is a second cycle of the turn
 *   permission  a permission request is open: the message is held until that is answered
 *   hang        a tool call runs, and the agent never ends the turn after the message
 *   late        the last reply is being written: the message is taken, the reply goes on to its end
 *               and the turn ends without another cycle
 *
 * `MOCK_STEER_LIKE` is the agent whose reports it copies: `text-id`, the text of each model call
 * under an id of its own (Claude Code, OpenCode), or `usage`, the usage after each call and an id
 * for each part of a call's reply (Codex).
 *
 * The turn then says `HEARD:<text>` and, with `<kind> <path>`, asks permission for that call and
 * says ALLOWED or DENIED. The prompt is answered once, after all of it.
 */
import { appendFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  RequestError,
  type AgentContext,
  type InitializeResponse,
  type SessionUpdate,
  type ToolKind,
} from "@agentclientprotocol/sdk";
import { z } from "zod";

const mode = process.env["MOCK_STEER"];
const like = process.env["MOCK_STEER_LIKE"];

export const steerable = z.object({
  sessionId: z.string(),
  prompt: z.array(z.object({ type: z.literal("text"), text: z.string() })),
  _meta: z.object({
    steering: z.object({ idleBehavior: z.literal("promptRequired") }),
  }),
});

/** What `initialize` says of it: nothing unless the agent takes messages. */
export const steerMeta = (): Pick<InitializeResponse, "_meta"> =>
  mode === undefined ? {} : { _meta: { steering: { supported: true } } };

/** The turns that wait for a message, by session. */
const waiting = new Map<string, (text: string) => void>();
const cancelled = new Map<string, () => void>();

async function send(
  client: AgentContext,
  sessionId: string,
  update: SessionUpdate,
): Promise<void> {
  await client.notify("session/update", { sessionId, update });
}

/** Text of the model call `call`; `part` tells the parts of one call's reply apart. */
const say = (
  client: AgentContext,
  sessionId: string,
  text: string,
  call = 1,
  part = 1,
) =>
  send(client, sessionId, {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text },
    ...(like === "text-id" && { messageId: `call-${call}` }),
    ...(like === "usage" && { messageId: `item-${call}-${part}` }),
  });

/** The end of a model call, for an agent that reports the usage of each. */
const callEnds = async (client: AgentContext, sessionId: string) => {
  if (like === "usage")
    await send(client, sessionId, {
      sessionUpdate: "usage_update",
      used: 10,
      size: 100,
    });
};

interface SteerAnswer {
  outcome: "injected" | "promptRequired" | "startedNewTurn" | "failed";
}

/** The answer to a `_session/steering`: whether the running turn took the message. */
export function steerAnswer({
  sessionId,
  prompt,
}: z.output<typeof steerable>): SteerAnswer {
  if (mode === "refuses" || mode === "fails")
    // One line for each request, so that a test can count them.
    appendFileSync(
      path.join(process.env["MOCK_STATE_DIR"] ?? "", `asked-${mode}`),
      "asked\n",
    );
  if (mode === "refuses") throw RequestError.internalError();
  if (mode === "fails") return { outcome: "failed" };
  const hear = waiting.get(sessionId);
  if (hear !== undefined) {
    waiting.delete(sessionId);
    hear(prompt.map(({ text }) => text).join(""));
    return { outcome: "injected" };
  }
  if (mode !== "starts") return { outcome: "promptRequired" };
  // A turn of the agent's own: the file says that the client cancelled it.
  const file = path.join(process.env["MOCK_STATE_DIR"] ?? "", "own-turn-over");
  cancelled.set(sessionId, () => writeFileSync(file, ""));
  return { outcome: "startedNewTurn" };
}

/** `session/cancel`: ends the turn the agent started by itself. */
export function cancelOwnTurn(sessionId: string): void {
  cancelled.get(sessionId)?.();
  cancelled.delete(sessionId);
}

async function permitted(
  client: AgentContext,
  sessionId: string,
  kind: ToolKind,
  target: string,
): Promise<boolean> {
  const { outcome } = await client.request("session/request_permission", {
    sessionId,
    toolCall: {
      toolCallId: `ask-${target}`,
      title: `${kind} ${target}`,
      kind,
      rawInput: { file_path: target },
    },
    options: [
      { optionId: "yes", name: "Allow", kind: "allow_once" },
      { optionId: "no", name: "Deny", kind: "reject_once" },
    ],
  });
  return outcome.outcome === "selected" && outcome.optionId === "yes";
}

/** The turn of `@steered`; see the head of this file. */
export async function steered(
  client: AgentContext,
  sessionId: string,
  [when = "tool", kind, target = "file.txt"]: string[],
  cancels: Map<string, () => void>,
): Promise<void> {
  const message = new Promise<string>((resolve) =>
    waiting.set(sessionId, resolve),
  );
  const toolCallId = "long";
  if (when === "permission") {
    let open = true;
    const held = message.then(() => open);
    await permitted(client, sessionId, "read", "first.txt");
    open = false;
    await say(client, sessionId, `HELD:${await held}\n`);
  } else if (when === "after" || when === "late") {
    await say(client, sessionId, "FIRST REPLY\n");
  } else {
    await send(client, sessionId, {
      sessionUpdate: "tool_call",
      toolCallId,
      title: "a long command",
      kind: "execute",
      status: "in_progress",
    });
  }
  const text = await message;
  // The answer to the steering goes out first: no model has seen the message as it is taken.
  await new Promise((resolve) => setImmediate(resolve));
  if (when === "tool")
    await send(client, sessionId, {
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: "completed",
    });
  if (when === "late") {
    await say(client, sessionId, "THE REST\n", 1, 2);
    return callEnds(client, sessionId);
  }
  if (when === "after") await callEnds(client, sessionId);
  await say(client, sessionId, `HEARD:${text}\n`, 2);
  if (when === "hang")
    await new Promise<void>((resolve) => cancels.set(sessionId, resolve));
  if (kind === undefined) return;
  const asked = z.enum(["read", "edit"]).parse(kind);
  const allowed = await permitted(client, sessionId, asked, target);
  await say(client, sessionId, allowed ? "ALLOWED" : "DENIED");
}
