/**
 * Documents attached to a task: what kinds there are, how large one may be, how a name and a
 * title are read from a file, and what a `document.attached` event says (docs/execution.md).
 *
 * A document is a spec, a design or a mock-up that belongs to one task. It is a self-contained
 * HTML page, Markdown or plain text, written by the person who started the task, or by the agent
 * or the command of one of its stages. The runtime stores the text as a blob of the factory's store and keeps
 * only its name, title, kind, size, digest, version and who attached it in the log.
 */
import type { Actor } from "../exec/actor.js";

/** What a document is: the three kinds the runtime accepts. */
export type DocumentKind = "html" | "markdown" | "text";

/** Who attached a document: the person who started the task, or one visit of one stage. */
export type DocumentSource =
  | { kind: "person" }
  | { kind: "stage"; stage: string; visit: number };

/** The payload of a `document.attached` event. The content is never in the event. */
export interface DocumentAttachedPayload {
  /** Unique in the task; the file name unless the attacher gave one. */
  name: string;
  /** The HTML `<title>`, the first Markdown heading, or the name. */
  title: string;
  kind: DocumentKind;
  /** Size of the text in bytes (UTF-8). */
  size: number;
  /** sha256 of the text; the blob is `blobs/<sha256>` of the factory folder. */
  sha256: string;
  /** 1 for the first attachment of this name in the task, then 2, 3, ... */
  version: number;
  by: DocumentSource;
  /** Who gave it with the task; absent for a stage's document, and in older logs. */
  actor?: Actor;
}

/** A listed file a stage declared that it never wrote (`document.not_found`). */
interface DocumentNotFoundPayload {
  visit: number;
  /** The paths of `x-ofs.documents` that were not there, as the stage wrote them. */
  paths: string[];
}

/** A listed file of a command stage that broke a rule and was left out (`document.refused`). */
interface DocumentRefusedPayload {
  visit: number;
  /** The path of `x-ofs.documents`, as the stage wrote it. */
  path: string;
  /** The rule it broke, in a sentence. */
  reason: string;
}

/** A document whose copy for the task's agents could not be written (`document.not_written`). */
interface DocumentNotWrittenPayload {
  visit: number;
  /** The document's name in the task. */
  name: string;
  /** What the system said. */
  reason: string;
}

/** The events of a task's documents (docs/execution.md): a spec, a design or a mock-up. */
export interface DocumentPayloadMap {
  /** One document attached, by the person who started the task or by a stage; text in a blob. */
  "document.attached": DocumentAttachedPayload;
  /** A file a stage's `x-ofs.documents` listed was not there; not an error (decision 263). */
  "document.not_found": DocumentNotFoundPayload;
  /** A file a command stage listed broke a rule: left out, the task goes on (1026). */
  "document.refused": DocumentRefusedPayload;
  /** A document has no copy of its own content in the scratch folder; the turn goes on without. */
  "document.not_written": DocumentNotWrittenPayload;
}

/** Largest text one document may hold. */
export const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
/** Largest total of every document of one task, every version counted. */
export const MAX_TASK_DOCUMENT_BYTES = 8 * 1024 * 1024;
/** Most characters of documents one prompt carries; beyond it the text is cut (prompt.ts). */
export const MAX_PROMPT_DOCUMENT_CHARS = 60_000;
/** Longest title kept; a longer one is cut here. */
const MAX_TITLE_CHARS = 200;

/** File name endings a document may have, and what each one is. */
const KINDS: ReadonlyArray<readonly [string, DocumentKind]> = [
  [".html", "html"],
  [".htm", "html"],
  [".md", "markdown"],
  [".txt", "text"],
];

/** The endings in the words a message uses. */
export const DOCUMENT_EXTENSIONS = KINDS.map(([ext]) => ext).join(", ");

/** A document's name in the task: a plain file name, so no address can be built from it. */
export const DOCUMENT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

/** What a file name says the document is, or undefined when the runtime does not accept it. */
export function documentKind(name: string): DocumentKind | undefined {
  const lower = name.toLowerCase();
  return KINDS.find(([ext]) => lower.endsWith(ext))?.[1];
}

/** The last segment of a path written with `/` or `\`. */
export function fileName(path: string): string {
  return path.split(/[/\\]/).filter(Boolean).at(-1) ?? "";
}

const cut = (text: string): string =>
  text.length > MAX_TITLE_CHARS ? text.slice(0, MAX_TITLE_CHARS) : text;

/** The text of the page's `<title>`, with its entities decoded, or undefined. */
function htmlTitle(content: string, decode: (text: string) => string): string {
  const found = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(content)?.[1];
  return found === undefined ? "" : decode(found).replace(/\s+/g, " ").trim();
}

/**
 * The first Markdown heading, or "": a line of `#` to `######` without its hashes, or a line
 * underlined with `=` or `-` (the two forms Markdown has), whichever comes first.
 */
function markdownTitle(content: string): string {
  const hashes = /^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t]*#*[ \t]*$/m.exec(content);
  const underlined =
    /^[ \t]{0,3}(\S.*?)[ \t]*\r?\n[ \t]{0,3}(?:=+|-+)[ \t]*$/m.exec(content);
  const first =
    underlined !== null && (hashes === null || underlined.index < hashes.index)
      ? underlined
      : hashes;
  return first?.[1]?.trim() ?? "";
}

/**
 * The title of a document: the HTML `<title>`, the first Markdown heading, or the name
 * (`decode` decodes HTML entities; `html-text.ts` has it).
 */
export function documentTitle(
  kind: DocumentKind,
  content: string,
  name: string,
  decode: (text: string) => string,
): string {
  const found =
    kind === "html"
      ? htmlTitle(content, decode)
      : kind === "markdown"
        ? markdownTitle(content)
        : "";
  return cut(found === "" ? name : found);
}
