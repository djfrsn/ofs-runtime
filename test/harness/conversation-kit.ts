/** What an agent reports in a turn, in the forms of the Claude adapter, and a sink in memory. */
import type {
  SessionUpdate,
  ToolCallContent,
  ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import { conversationOf } from "../../src/harness/conversation.js";
import { TurnCollector } from "../../src/harness/turn.js";
import type {
  ConversationEntry,
  Kept,
  KeptPlace,
  ResultSink,
} from "../../src/model/conversation.js";

export const CWD = "/work/project";

type Report = Partial<Omit<ToolCallUpdate, "toolCallId">>;

/** One call from its start to its end. */
export function call(
  toolCallId: string,
  start: Report,
  end: Report = {},
): SessionUpdate[] {
  return [
    {
      sessionUpdate: "tool_call_update",
      toolCallId,
      title: toolCallId,
      status: "pending",
      ...start,
    },
    {
      sessionUpdate: "tool_call_update",
      toolCallId,
      status: "completed",
      ...end,
    },
  ];
}

export const textOf = (text: string): ToolCallContent[] => [
  { type: "content", content: { type: "text", text } },
];

export const thought = (text: string, messageId?: string): SessionUpdate => ({
  sessionUpdate: "agent_thought_chunk",
  ...(messageId !== undefined && { messageId }),
  content: { type: "text", text },
});

export const plan = (...items: [string, "pending" | "completed"][]) =>
  ({
    sessionUpdate: "plan",
    entries: items.map(([content, status]) => ({
      content,
      status,
      priority: "medium" as const,
    })),
  }) satisfies SessionUpdate;

export const read = (path: string, text: string, id = `read ${path}`) =>
  call(
    id,
    {
      kind: "read",
      rawInput: { file_path: path },
      locations: [{ path, line: 1 }],
    },
    { content: textOf(`\`\`\`\n${text}\n\`\`\``) },
  );

/** A command and what it wrote; a failed one says so as Claude Code does. */
export const run = (command: string, output: string, failed = false) =>
  call(
    `run ${command}`,
    {
      kind: "execute",
      rawInput: { command },
      content: textOf("Runs a command"),
    },
    {
      status: failed ? "failed" : "completed",
      rawOutput: failed ? `Exit code 1\n${output}` : output,
      content: textOf(`\`\`\`console\n${output}\n\`\`\``),
    },
  );

export const change = (path: string, oldText: string, newText: string) =>
  call(
    `change ${path}`,
    {
      kind: "edit",
      rawInput: { file_path: path, old_string: oldText, new_string: newText },
      locations: [{ path }],
    },
    { content: [{ type: "diff", path, oldText, newText }] },
  );

/** What a turn with these updates gives to a request's `results`. */
export function played(
  updates: readonly SessionUpdate[],
  sink: ResultSink,
  options: {
    cwd?: string;
    env?: Record<string, string>;
    thinking?: "summary";
  } = {},
) {
  let now = Date.parse("2026-12-01T10:00:00Z");
  const collector = new TurnCollector(
    "t-1:implementer",
    undefined,
    () => (now += 1000),
    undefined,
    conversationOf(sink, options.cwd ?? CWD, undefined, {
      ...options,
      env: options.env,
    }),
  );
  for (const update of updates) collector.onUpdate(update);
  return collector.result();
}

/** The file of a turn, in memory. */
export class MemorySink implements ResultSink {
  file = Buffer.alloc(0);

  put(content: Uint8Array): KeptPlace {
    const place = { at: this.file.length, bytes: content.length };
    this.file = Buffer.concat([this.file, content]);
    return place;
  }

  blank({ at, bytes }: KeptPlace): void {
    this.file.fill(0, at, at + bytes);
  }

  text({ place }: Pick<Kept, "place">): string {
    if (place === undefined) throw new Error("this content is not kept");
    return this.file.toString("utf8", place.at, place.at + place.bytes);
  }
}

/** The calls of a conversation. */
export const callsIn = (
  entries: readonly ConversationEntry[] | undefined,
): Extract<ConversationEntry, { type: "call" }>[] =>
  (entries ?? []).flatMap((entry) => (entry.type === "call" ? [entry] : []));
