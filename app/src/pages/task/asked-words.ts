/**
 * The words of a question: what is asked, for the head of its box, and the rest of it. An agent
 * writes its question as one text; where that text names its parts, each of them is a row.
 */
import { firstSentence } from "./finding-words.ts";

/** Longer than this it is cut in the head, so all of it is given once more under it. */
const MOST = 120;

interface AskedPart {
  readonly label: string;
  readonly text: string;
}

export interface AskedWords {
  /** What is asked, on one line, as it was written. */
  readonly title: string;
  /** What else was written, apart from the parts; empty for nothing. */
  readonly rest: string;
  readonly parts: readonly AskedPart[];
}

/** The parts an agent is known to name. Any other line with a colon is a part of its text. */
const LABELS =
  "recommended|recommendation|my recommendation|why|why it stopped|why i stopped|reason|reasons|done so far|so far|options|assumptions|context";

/** `**Why it stopped:** …`, `Recommended: …`, or a heading of those words. */
const PART = new RegExp(
  String.raw`^\s*(?:#{1,6}\s+)?(?:\*\*|__)?(${LABELS})(?:\*\*|__)?(?::(?:\*\*|__)?\s*(.*)|\s*)$`,
  "i",
);
/** Without a colon such words are a part only where they are written as a heading. */
const HEADING = /^\s*(?:#{1,6}\s+|\*\*|__)/;

const opened = (words: string) =>
  words.charAt(0).toUpperCase() + words.slice(1).toLowerCase();

/** The text before the first part, and each part with its own lines. */
function partsOf(text: string) {
  const before: string[] = [];
  const parts: { readonly label: string; readonly lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const [, label, first] = PART.exec(line) ?? [];
    if (label !== undefined && (first !== undefined || HEADING.test(line)))
      parts.push({ label: opened(label), lines: [first ?? ""] });
    else (parts.at(-1)?.lines ?? before).push(line);
  }
  return {
    before: before.join("\n").trim(),
    parts: parts
      .map(({ label, lines }) => ({ label, text: lines.join("\n").trim() }))
      .filter((part) => part.text !== ""),
  };
}

/**
 * A question that ends its text: what is said before it only leads to it. A sentence ends where the
 * next one begins, so the point of `orders.v2` or of "e.g." ends none.
 */
const LAST =
  /(?:^|\n|[.!?]\s+(?=[\p{Lu}`*"(]))((?:(?![.!?]\s+[\p{Lu}`*"(])[^\n])+\?)$/u;

/** Without the blank lines around it. The lines keep how far they are set in. */
const unpadded = (text: string) => text.replace(/^(?:\s*\n|\s+)/, "").trimEnd();

function titleAndRest(text: string) {
  const asked = LAST.exec(text)?.[1];
  const title = asked ?? firstSentence(text) ?? text;
  if (title.length > MOST) return { title, rest: text };
  const rest =
    asked === undefined
      ? text.slice(title.length)
      : text.slice(0, -title.length);
  return { title: title.trim(), rest: unpadded(rest) };
}

export function askedWords(question: string, byAgent: boolean): AskedWords {
  const text = question.trim();
  const read = byAgent ? partsOf(text) : { before: text, parts: [] };
  // A text that begins with a part asks nothing before it: it is then the text it is.
  const { before, parts } =
    read.before === "" ? { before: text, parts: [] } : read;
  return { ...titleAndRest(before), parts };
}
