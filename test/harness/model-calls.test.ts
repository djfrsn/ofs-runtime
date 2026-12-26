// @module-tag data
/**
 * Whether an agent read a message it took into a running turn (`src/harness/model-calls.ts`), from
 * the reports of each kind of agent. That the driver asks it is `steering.test.ts`.
 */
import type { SessionUpdate } from "@agentclientprotocol/sdk";
import { expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import type { AgentWays } from "../../src/harness/agent-ways.js";
import { ModelCalls } from "../../src/harness/model-calls.js";

const text = (messageId?: string): SessionUpdate => ({
  sessionUpdate: "agent_message_chunk",
  content: { type: "text", text: "words" },
  ...(messageId !== undefined && { messageId }),
});
const thought: SessionUpdate = {
  sessionUpdate: "agent_thought_chunk",
  content: { type: "text", text: "hm" },
};
const usage: SessionUpdate = {
  sessionUpdate: "usage_update",
  used: 1,
  size: 2,
};
const begins = (toolCallId: string, rawInput?: JsonObject): SessionUpdate => ({
  sessionUpdate: "tool_call",
  toolCallId,
  title: "a tool",
  status: "in_progress",
  ...(rawInput !== undefined && { rawInput }),
});
const ends = (toolCallId: string): SessionUpdate => ({
  sessionUpdate: "tool_call_update",
  toolCallId,
  status: "completed",
});
const ofSubagent = (update: SessionUpdate): SessionUpdate => ({
  ...update,
  _meta: { claudeCode: { parentToolUseId: "task" } },
});

const TAKEN = "the message is taken";

/** How many messages are unread at the end of a turn with these reports. */
function unread(
  callEnds: AgentWays["callEnds"],
  turn: readonly (SessionUpdate | typeof TAKEN)[],
): number {
  const calls = new ModelCalls(callEnds);
  for (const step of turn)
    if (step === TAKEN) calls.take();
    else calls.onUpdate(step);
  return calls.unread;
}

it.for([undefined, "text-id", "usage"] as const)(
  "is read by the call after the tool that ran as it came (%s)",
  (callEnds) => {
    const during = [text("1"), begins("a"), TAKEN, ends("a")] as const;
    expect(unread(callEnds, [...during, text("2")])).toBe(0);
    expect(unread(callEnds, [...during, thought])).toBe(0);
    // The turn ended before the model said or did anything more.
    expect(unread(callEnds, during)).toBe(1);
  },
);

it("is not read by the call that was under way as it came", () => {
  // Between a tool and the reply to its result, no words show that the call has begun.
  const gap = [begins("a"), ends("a"), TAKEN, text("2")] as const;
  expect(unread("text-id", gap)).toBe(1);
  expect(unread("text-id", [...gap, text("3")])).toBe(0);
  expect(unread("usage", [...gap, usage])).toBe(1);
  expect(unread("usage", [...gap, usage, text("3")])).toBe(0);
  // Codex gives each part of one reply an id of its own.
  expect(unread("usage", [thought, TAKEN, text("1"), text("2")])).toBe(1);
});

it("is not read because of a tool the model does not wait for", () => {
  // In the background: the model writes on while it runs.
  const background = [
    begins("a"),
    text("1"),
    TAKEN,
    ends("a"),
    text("1"),
  ] as const;
  expect(unread("text-id", background)).toBe(1);
  // A subagent's own tools and words.
  const nested = [begins("a"), ends("a"), text("9")].map(ofSubagent);
  expect(unread("text-id", [text("1"), TAKEN, ...nested])).toBe(1);
  // Codex searches the web inside the model call.
  const search = begins("a", { type: "webSearch", id: "a" });
  expect(unread("usage", [TAKEN, search, ends("a"), text("1")])).toBe(1);
});

it("is counted from the last: the messages before the agent went on are read", () => {
  expect(
    unread(undefined, [begins("a"), TAKEN, TAKEN, ends("a"), text(), TAKEN]),
  ).toBe(1);
});
