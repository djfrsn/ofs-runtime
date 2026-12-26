/**
 * What an agent's report of a finished call says came back. ACP has one place for it, `content`,
 * and agents add their own forms: what a command wrote and its exit code in `_meta`, and `rawOutput`.
 * The first is read, and the others in this order where it is empty.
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

/** What a command's terminal said, in the `_meta` of the reports of its call. */
export interface TerminalReport {
  /** What it wrote since the report before. */
  wrote?: string | undefined;
  exitCode?: number | undefined;
}

export interface Reported extends TerminalReport {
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

const terminalText = optional(z.looseObject({ data: z.string() }));

/** The fields in which ACP agents report a terminal the client does not run; `codex-acp` sends them. */
const terminalMeta = z.looseObject({
  terminal_output: terminalText,
  terminal_output_delta: terminalText,
  terminal_exit: optional(z.looseObject({ exit_code: z.number().int() })),
});

/** What a report says of its command's terminal; undefined when it says nothing of one. */
export function terminalReport({
  _meta: given,
}: {
  _meta?: unknown;
}): TerminalReport | undefined {
  const meta = terminalMeta.safeParse(given).data;
  const wrote = (meta?.terminal_output_delta ?? meta?.terminal_output)?.data;
  const exitCode = meta?.terminal_exit?.exit_code;
  return wrote === undefined && exitCode === undefined
    ? undefined
    : { wrote, exitCode };
}

/** A `rawOutput` that says how a command ended and nothing of what it wrote. */
const onlyExit = z.union([
  z.strictObject({ exit_code: z.number().nullable() }),
  z.strictObject({ exitCode: z.number().nullable() }),
]);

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

/** The kinds of call that may be a command: Codex calls one that reads or searches by what it does. */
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

interface CameParts {
  parts: CamePart[];
  /** They are what a terminal said. */
  fromTerminal: boolean;
}

function cameParts(
  callKind: string,
  { content, wrote = "", rawOutput }: Reported,
): CameParts {
  const parts = partsOf(content ?? []);
  const changed = content?.some(({ type }) => type === "diff") ?? false;
  if (parts.length > 0 || changed) return { parts, fromTerminal: false };
  if (wrote !== "") return { parts: [{ text: wrote }], fromTerminal: true };
  const nothing =
    BY_CALL.has(callKind) && onlyExit.safeParse(rawOutput).success;
  const text = nothing ? "" : rawText(rawOutput);
  return { parts: text === "" ? [] : [{ text }], fromTerminal: false };
}

/**
 * The exit code an agent gives in a field, or the words Claude Code begins a failure with. `text` is
 * absent when it is a command's own output, which may begin with the same words.
 */
function exitCodeOf(
  callKind: string,
  { exitCode, rawOutput }: Reported,
  text: string | undefined,
): number | undefined {
  if (exitCode !== undefined || !BY_CALL.has(callKind)) return exitCode;
  const own = rawObject.safeParse(rawOutput).data;
  const given = own?.exitCode ?? own?.exit_code ?? own?.metadata?.exit;
  if (given !== undefined || callKind !== "execute" || text === undefined)
    return given;
  const said = /^Exit code (\d+)(?:\n|$)/.exec(
    isString(rawOutput) ? rawOutput : text,
  );
  return said === null ? undefined : Number(said[1]);
}

/** `callKind` is ACP's kind of the call. */
export function cameBack(callKind: string, reported: Reported): CameBack {
  const changes = (reported.content ?? []).flatMap((item) =>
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
  const { parts, fromTerminal } = cameParts(callKind, reported);
  const [first] = parts;
  const text = first !== undefined && "text" in first ? first.text : "";
  const exitCode = exitCodeOf(
    callKind,
    reported,
    fromTerminal ? undefined : text,
  );
  const came = { parts, changes, ...(exitCode !== undefined && { exitCode }) };
  if (changes.length > 0) return { ...came, kind: "change" };
  if (parts.some((part) => "picture" in part))
    return { ...came, kind: "picture" };
  if (parts.length === 0)
    return { ...came, kind: exitCode === undefined ? "nothing" : "output" };
  const byText = fromTerminal ? "output" : kindOfText(text);
  return { ...came, kind: BY_CALL.get(callKind) ?? byText };
}
