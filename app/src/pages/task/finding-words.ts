/** A finding as a line of its own: its first sentence as the title, and the rest under it. */

/** What Markdown writes around words, which a title is drawn without. */
const plain = (text: string) =>
  text
    .replace(/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, "")
    .replaceAll(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replaceAll(/[`*]/g, "")
    .trim();

/** A cut inside of code or bold text would leave a mark of it open on each side. */
const isWhole = (text: string) =>
  text.split("`").length % 2 === 1 && text.split("**").length % 2 === 1;

/** The first sentence of a text as it was written; undefined where a cut would leave a mark open. */
export function firstSentence(text: string): string | undefined {
  const line = text.split("\n", 1)[0] ?? "";
  const sentence = /^.*?[.!?](?=\s+[\p{Lu}`*"(]|\s*$)/u.exec(line)?.[0] ?? line;
  return [sentence, line].find(isWhole);
}

export interface FindingWords {
  readonly title: string;
  /** What is left of it, as Markdown; undefined where the title is all of it. */
  readonly rest: string | undefined;
}

export function findingWords(description: string): FindingWords {
  const text = description.trim();
  const first = firstSentence(text);
  // A line that is no text by itself, such as a fence of code, stays with what it belongs to.
  const title = plain(first ?? text.split("\n", 1)[0] ?? "");
  if (first === undefined || title === "")
    return { title: title === "" ? "Finding" : title, rest: text || undefined };
  return { title, rest: text.slice(first.length).trim() || undefined };
}
