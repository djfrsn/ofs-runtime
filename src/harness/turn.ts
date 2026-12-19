/**
 * Collects one prompt turn from `session/update` notifications and permission decisions:
 * the agent's message text, its tool calls (with the policy's answers) and usage.
 */
import type {
  SessionUpdate,
  ToolCall,
  ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import type { ToolCallRecord } from "../model/types.js";
import type { HarnessEventListener } from "./events.js";
import { commandPaths } from "./permissions.js";

type ToolInfo = Partial<ToolCall> | ToolCallUpdate;

function rawInput(tool: ToolInfo): Record<string, unknown> | undefined {
  const raw = tool.rawInput;
  return typeof raw === "object" && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : undefined;
}

/** The command line of an `execute` tool call: `rawInput.command` (string or argv), else the title. */
export function toolCommand(tool: ToolInfo): string | undefined {
  const command = rawInput(tool)?.["command"];
  if (typeof command === "string") return command;
  if (Array.isArray(command) && command.every((c) => typeof c === "string"))
    return command.join(" ");
  if (tool.kind === "execute" && tool.title) return tool.title;
  return undefined;
}

/** The agent's own tool name when it reports one (Claude: `_meta.claudeCode.toolName`). */
export function toolName(tool: ToolInfo): string | undefined {
  const meta = tool._meta;
  const claude =
    meta && typeof meta === "object"
      ? (meta as Record<string, unknown>)["claudeCode"]
      : undefined;
  if (claude && typeof claude === "object") {
    const name = (claude as Record<string, unknown>)["toolName"];
    if (typeof name === "string") return name;
  }
  return typeof tool.name === "string" ? tool.name : undefined;
}

/** Paths a tool call names: its locations, path-like input fields and, for commands, path-like words. */
export function toolPaths(tool: ToolInfo): string[] {
  const paths = (tool.locations ?? []).map((l) => l.path);
  const raw = rawInput(tool);
  for (const key of ["file_path", "path", "notebook_path"]) {
    const value = raw?.[key];
    if (typeof value === "string" && value) paths.push(value);
  }
  const command = toolCommand(tool);
  if (command !== undefined && tool.kind === "execute")
    paths.push(...commandPaths(command));
  return [...new Set(paths)];
}

export interface CollectedTurn {
  text: string;
  toolCalls: ToolCallRecord[];
  /** The last cost the agent reported during the turn, in USD. */
  reportedCostUsd?: number;
}

export class TurnCollector {
  private readonly segments: string[] = [];
  private current = "";
  private lastMessageId: string | undefined;
  private readonly calls = new Map<string, ToolCallRecord>();
  private reportedCost: number | undefined;
  private readonly sessionKey: string;
  private readonly emit: HarnessEventListener | undefined;

  constructor(sessionKey: string, emit?: HarnessEventListener) {
    this.sessionKey = sessionKey;
    this.emit = emit;
  }

  private closeSegment(): void {
    if (this.current.trim()) this.segments.push(this.current);
    this.current = "";
  }

  private upsert(id: string, tool: ToolInfo): ToolCallRecord {
    const record = this.calls.get(id) ?? { kind: "other", title: "" };
    if (tool.kind) record.kind = tool.kind;
    if (tool.title) record.title = tool.title;
    if (tool.status) record.status = tool.status;
    const command = toolCommand(tool);
    if (
      command !== undefined &&
      (record.kind === "execute" || tool.kind === "execute")
    )
      record.command = command;
    this.calls.set(id, record);
    return record;
  }

  onUpdate(update: SessionUpdate): void {
    switch (update.sessionUpdate) {
      case "agent_message_chunk": {
        if (update.content.type !== "text") return;
        const id = update.messageId ?? undefined;
        if (
          id !== undefined &&
          this.lastMessageId !== undefined &&
          id !== this.lastMessageId
        )
          this.closeSegment();
        if (id !== undefined) this.lastMessageId = id;
        this.current += update.content.text;
        this.emit?.({
          type: "text",
          sessionKey: this.sessionKey,
          text: update.content.text,
        });
        return;
      }
      case "tool_call":
      case "tool_call_update": {
        this.closeSegment();
        const record = this.upsert(update.toolCallId, update);
        this.emit?.({
          type: "tool-call",
          sessionKey: this.sessionKey,
          toolCallId: update.toolCallId,
          record: { ...record },
        });
        return;
      }
      case "usage_update": {
        if (typeof update.cost?.amount === "number")
          this.reportedCost = update.cost.amount;
        return;
      }
      default:
        return;
    }
  }

  /** Records the policy's answer to a permission request, creating the tool call record if no `tool_call` came first. */
  recordPermission(
    tool: ToolCallUpdate,
    decision: "allowed" | "denied",
  ): ToolCallRecord {
    const record = this.upsert(tool.toolCallId, tool);
    record.permission = decision;
    return record;
  }

  result(): CollectedTurn {
    this.closeSegment();
    const out: CollectedTurn = {
      text: this.segments.join("\n\n"),
      toolCalls: [...this.calls.values()].map((r) => ({ ...r })),
    };
    if (this.reportedCost !== undefined)
      out.reportedCostUsd = this.reportedCost;
    return out;
  }
}
