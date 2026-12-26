/**
 * Whether an agent went on after it took a message into a running turn (docs/harness.md, "A
 * message during a turn"). An agent says that it took one also while it writes its last reply, and
 * may then end the turn without a word about it. What it was handed is read by the model call that
 * begins next, so a message counts as read once that call has put something out.
 *
 * No agent reports its model calls. That one ended is seen
 *
 * - at every agent by a tool call that ends: the model waited for it, and is given its result next;
 * - else by what the agent itself marks each call with (`AgentWays.callEnds`).
 *
 * In doubt a message counts as not read: it is given again, which costs a turn, and is not lost.
 */
import type { SessionUpdate } from "@agentclientprotocol/sdk";
import { z } from "zod";
import type { AgentWays } from "./agent-ways.js";

type ToolUpdate = Extract<
  SessionUpdate,
  { sessionUpdate: "tool_call" | "tool_call_update" }
>;

/** What Claude Code writes on the reports of a subagent: they say nothing of the model that was written to. */
const OfSubagent = z.object({
  _meta: z.object({ claudeCode: z.object({ parentToolUseId: z.string() }) }),
});

/** A web search of Codex. Its provider runs it inside the model call, which goes on after it. */
const WebSearch = z.object({ type: z.literal("webSearch") });
/** The title of the other tool of that kind, whose report names nothing else. */
const IMAGE_GENERATION = "Image generation";

const insideCall = ({ rawInput, title }: ToolUpdate): boolean =>
  title === IMAGE_GENERATION || WebSearch.safeParse(rawInput).success;

export class ModelCalls {
  private readonly callEnds: AgentWays["callEnds"];
  /** The tool calls that were reported. */
  private readonly known = new Set<string>();
  /** Those the model waits for: it has put out no words since they began. */
  private readonly awaited = new Set<string>();
  /** The id of the text the running model call writes; undefined until it wrote some. */
  private text: string | undefined;
  /** How many messages the agent took. */
  private taken = 0;
  /** How many of them the model call that begins next is given. */
  private given = 0;
  /** How many of them were given to a call that has put something out. */
  private read = 0;

  constructor(callEnds: AgentWays["callEnds"]) {
    this.callEnds = callEnds;
  }

  /** The agent took one more message into the turn. */
  take(): void {
    this.taken += 1;
  }

  /** How many of the messages it took, counted from the last, no model call is known to have read. */
  get unread(): number {
    return this.taken - this.read;
  }

  onUpdate(update: SessionUpdate): void {
    if (OfSubagent.safeParse(update).success) return;
    switch (update.sessionUpdate) {
      case "agent_message_chunk":
        this.onText(update.messageId ?? undefined);
        this.onWords();
        return;
      case "agent_thought_chunk":
        this.onWords();
        return;
      case "tool_call":
      case "tool_call_update":
        this.onTool(update);
        return;
      case "usage_update":
        if (this.callEnds === "usage") this.ended();
        return;
      default:
        return;
    }
  }

  private ended(): void {
    this.given = this.taken;
    this.text = undefined;
  }

  /** Text under another id than the one before it is that of another call. */
  private onText(id: string | undefined): void {
    if (this.callEnds !== "text-id" || id === undefined) return;
    if (this.text !== undefined && this.text !== id) this.ended();
    this.text = id;
  }

  private onWords(): void {
    // A model that writes while a tool runs does not wait for it: the tool runs in the background.
    this.awaited.clear();
    this.read = this.given;
  }

  private onTool(update: ToolUpdate): void {
    const { toolCallId: id, status } = update;
    if (!this.known.has(id)) {
      this.known.add(id);
      this.read = this.given;
      if (!insideCall(update)) this.awaited.add(id);
    }
    const over = status === "completed" || status === "failed";
    if (over && this.awaited.delete(id)) this.ended();
  }
}
