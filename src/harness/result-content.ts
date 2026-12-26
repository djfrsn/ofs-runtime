/**
 * What an agent's report of a finished call says came back. ACP has one place for it, `content`,
 * and agents add their own form in `rawOutput`; the first is read, and the second where it is empty.
 */
import type { ToolCallContent, ToolCallUpdate } from "@agentclientprotocol/sdk";
import { z } from "zod";
import { isString } from "../load/json.js";
import type { ResultKind } from "../model/conversation.js";

/** A change to one file, as ACP gives it. */
interface FileChange {
  path: string;
  oldText: string | null;
  newText: string;
}

/** A part of what came back, before anything of it is kept. */
export type CamePart = { text: string } | { picture: Buffer; mime: string };

export interface CameBack {
  kind: ResultKind;
  exitCode?: number;
  parts: CamePart[];
  /** The files of a `change`, in place of parts. */
  changes: FileChange[];
}

export interface Reported {
  content?: ToolCallUpdate["content"] | undefined;
  rawOutput?: unknown;
}

const optional = <T extends z.ZodType>(schema: T) =>
  schema.optional().catch(undefined);

/** The forms of `rawOutput` that are read: Codex's, OpenCode's and Antigravity's own names. */
const rawObject = z.looseObject({
  output: optional(z.string()),
  stdout: optional(z.string()),
  stderr: optional(z.string()),
  formatted_output: optional(z.string()),
  aggregated_output: optional(z.string()),
  exitCode: optional(z.number().int()),
  exit_code: optional(z.number().int()),
  metadata: optional(z.looseObject({ exit: optional(z.number().int()) })),
});

/** A list of blocks, as Claude's adapter passes a tool's own answer on. */
const rawBlocks = z.array(z.looseObject({ type: z.string() })).min(1);
const textBlock = z.looseObject({ type: z.literal("text"), text: z.string() });

/** Text in one Markdown fence, as Claude's adapter wraps it, without the fence. */
function unfenced(text: string): string {
  const fence = /^`{3,}/.exec(text)?.[0];
  const from = text.indexOf("\n");
  if (fence === undefined || from < 0 || !text.trimEnd().endsWith(`\n${fence}`))
    return text;
  const to = text.trimEnd().length - fence.length - 1;
  return to <= from ? "" : text.slice(from + 1, to);
}

/** The parts of ACP's `content`, its texts as one; a change is no part. */
function partsOf(content: readonly ToolCallContent[]): CamePart[] {
  const texts: string[] = [];
  const pictures: CamePart[] = [];
  for (const item of content) {
    if (item.type !== "content") continue;
    const block = item.content;
    if (block.type === "text") texts.push(unfenced(block.text));
    else if (block.type === "image")
      pictures.push({
        picture: Buffer.from(block.data, "base64"),
        mime: block.mimeType,
      });
    else if (block.type === "resource_link") texts.push(block.uri);
    else if (block.type === "resource" && "text" in block.resource)
      texts.push(block.resource.text);
    else texts.push(`[${block.type}]`);
  }
  const text = texts.join("\n");
  return text === "" ? pictures : [{ text }, ...pictures];
}

/** What a command wrote, from an agent's own form of it. */
function ownText(raw: unknown): string | undefined {
  const own = rawObject.safeParse(raw).data;
  if (own === undefined) return undefined;
  const whole = own.formatted_output ?? own.aggregated_output ?? own.output;
  if (whole !== undefined) return whole;
  const streams = [own.stdout, own.stderr].filter((one) => one !== undefined);
  return streams.length === 0 ? undefined : streams.filter(Boolean).join("\n");
}

/** The text of a `rawOutput`; "" for none. */
function rawText(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (isString(raw)) return raw;
  const blocks = rawBlocks.safeParse(raw);
  if (blocks.success)
    return blocks.data
      .flatMap((block) => textBlock.safeParse(block).data?.text ?? [])
      .join("\n");
  return ownText(raw) ?? JSON.stringify(raw);
}

/** The exit code an agent gives: a field of its own, or the words Claude Code begins a failure with. */
function exitCodeOf(raw: unknown, text: string): number | undefined {
  const own = rawObject.safeParse(raw).data;
  const given = own?.exitCode ?? own?.exit_code ?? own?.metadata?.exit;
  if (given !== undefined) return given;
  const said = /^Exit code (\d+)(?:\n|$)/.exec(isString(raw) ? raw : text);
  return said === null ? undefined : Number(said[1]);
}

const BY_CALL = new Map<string, ResultKind>([
  ["execute", "output"],
  ["read", "file"],
  ["search", "matches"],
]);

const records = z.array(z.record(z.string(), z.unknown())).min(1);
const record = z.record(z.string(), z.unknown());

/** What a tool's text is when its call does not say: JSON records, one of them, or a text. */
function kindOfText(text: string): ResultKind {
  if (!/^\s*[[{]/.test(text)) return "text";
  try {
    const parsed: unknown = JSON.parse(text);
    if (records.safeParse(parsed).success) return "list";
    return record.safeParse(parsed).success ? "record" : "text";
  } catch {
    return "text";
  }
}

/** `callKind` is ACP's kind of the call. */
export function cameBack(callKind: string, reported: Reported): CameBack {
  const content = reported.content ?? [];
  const changes = content.flatMap((item) =>
    item.type === "diff"
      ? [
          {
            path: item.path,
            oldText: item.oldText ?? null,
            newText: item.newText,
          },
        ]
      : [],
  );
  let parts = partsOf(content);
  if (parts.length === 0 && changes.length === 0) {
    const text = rawText(reported.rawOutput);
    if (text !== "") parts = [{ text }];
  }
  const [first] = parts;
  const text = first !== undefined && "text" in first ? first.text : "";
  const exitCode =
    callKind === "execute" ? exitCodeOf(reported.rawOutput, text) : undefined;
  const came = { parts, changes, ...(exitCode !== undefined && { exitCode }) };
  if (changes.length > 0) return { ...came, kind: "change" };
  if (parts.some((part) => "picture" in part))
    return { ...came, kind: "picture" };
  if (parts.length === 0)
    return { ...came, kind: exitCode === undefined ? "nothing" : "output" };
  return { ...came, kind: BY_CALL.get(callKind) ?? kindOfText(text) };
}
