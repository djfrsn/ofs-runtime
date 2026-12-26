/**
 * What a tool call says of itself, as the permission policy and the record of a turn read it: its
 * command, the tool's name and the paths it names. Agents write the same things in fields of their
 * own; the forms read here are Claude Code's, Codex's and Antigravity's, and ACP's own.
 */
import type { ToolCall, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { z } from "zod";
import type { PermissionQuery } from "./permissions.js";
import { commandPaths } from "./permissions-paths.js";

export type ToolInfo = Partial<ToolCall> | ToolCallUpdate;

/** A field that is ignored (read as absent) when it does not have the expected form. */
const ignoredUnless = <T extends z.ZodType>(schema: T) =>
  schema.optional().catch(undefined);

/** The fields of a tool call's `rawInput` the runtime reads; any other field is ignored. */
const toolInputSchema = z.object({
  command: ignoredUnless(z.union([z.string(), z.array(z.string())])),
  file_path: ignoredUnless(z.string()),
  path: ignoredUnless(z.string()),
  notebook_path: ignoredUnless(z.string()),
  // Antigravity's names.
  CommandLine: ignoredUnless(z.string()),
  Path: ignoredUnless(z.string()),
  ServerName: ignoredUnless(z.string()),
  ToolName: ignoredUnless(z.string()),
});

type ToolInput = z.output<typeof toolInputSchema>;

/** Claude's `_meta.claudeCode`: the tool's name and the call a helper agent is of; the rest is ignored. */
const claudeMetaSchema = z.object({
  claudeCode: ignoredUnless(
    z.object({
      toolName: ignoredUnless(z.string()),
      parentToolUseId: ignoredUnless(z.string()),
    }),
  ),
});

/** The id of the call that started the helper agent an update is of; Claude's adapter says it in `_meta`. */
export function parentCallId({
  _meta: meta,
}: {
  _meta?: unknown;
}): string | undefined {
  const parsed = claudeMetaSchema.safeParse(meta);
  return parsed.success ? parsed.data.claudeCode?.parentToolUseId : undefined;
}

/** Antigravity's one tool for every tool of an MCP server; which one is in its input. */
const ANTIGRAVITY_MCP_TOOL = "call_mcp_tool";

/** The tool call's `rawInput` when it is an object; undefined otherwise. */
function rawInput(tool: ToolInfo): ToolInput | undefined {
  const parsed = toolInputSchema.safeParse(tool.rawInput);
  return parsed.success ? parsed.data : undefined;
}

/** The command line a tool call states itself: `rawInput.command`, as a string or as argv. */
export function statedCommand(tool: ToolInfo): string | undefined {
  const raw = rawInput(tool);
  const command = raw?.command ?? raw?.CommandLine;
  if (command === undefined) return undefined;
  return Array.isArray(command) ? command.join(" ") : command;
}

/** The command line of an `execute` tool call: the one it states (string or argv), else the title. */
export function toolCommand(tool: ToolInfo): string | undefined {
  const command = statedCommand(tool);
  if (command !== undefined) return command;
  if (tool.kind === "execute" && tool.title) return tool.title;
  return undefined;
}

/**
 * The agent's own tool name when it reports one (Claude: `_meta.claudeCode.toolName`). A tool of
 * an MCP server has the name the rules of a policy know it by, `mcp__<server>__<tool>`.
 */
export function toolName(tool: ToolInfo): string | undefined {
  const { _meta: given } = tool;
  const meta = claudeMetaSchema.safeParse(given);
  const name = meta.success ? meta.data.claudeCode?.toolName : undefined;
  if (name !== undefined) return name;
  if (tool.name === ANTIGRAVITY_MCP_TOOL) {
    const raw = rawInput(tool);
    if (raw?.ServerName !== undefined && raw.ToolName !== undefined)
      return `mcp__${raw.ServerName}__${raw.ToolName}`;
  }
  return tool.name ?? undefined;
}

/**
 * The file or folder a search names in its title and nowhere else, as Codex does: `Search for 'x' in .env`,
 * `Search in '.env'`.
 */
export function searchedFile({ title }: ToolInfo): string | undefined {
  const at = title?.lastIndexOf(" in ") ?? -1;
  if (title == null || at < 0) return undefined;
  return title.slice(at + " in ".length).replace(/^'(.*)'$/, "$1");
}

/** Paths a tool call names: its locations, path-like input fields and, for commands, path-like words. */
export function toolPaths(tool: ToolInfo): string[] {
  const paths = (tool.locations ?? []).map((l) => l.path);
  const raw = rawInput(tool);
  for (const value of [
    raw?.file_path,
    raw?.path,
    raw?.notebook_path,
    raw?.Path,
  ]) {
    if (value) paths.push(value);
  }
  const command = toolCommand(tool);
  if (command !== undefined && tool.kind === "execute")
    paths.push(...commandPaths(command));
  return [...new Set(paths)];
}

/** What the permission policy looks at in a tool call of a session in `workspace`. */
export function permissionQuery(
  tool: ToolCallUpdate,
  workspace: string,
): PermissionQuery {
  const query: PermissionQuery = {
    kind: tool.kind ?? "other",
    title: tool.title ?? "",
    paths: toolPaths(tool),
    workspace,
  };
  const name = toolName(tool);
  if (name !== undefined) query.toolName = name;
  const command = toolCommand(tool);
  if (command !== undefined) query.command = command;
  return query;
}
