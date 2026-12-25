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

export interface FindingWords {
  readonly title: string;
  /** What is left of it, as Markdown; undefined where the title is all of it. */
  readonly rest: string | undefined;
}

export function findingWords(description: string): FindingWords {
  const text = description.trim();
  const line = text.split("\n", 1)[0] ?? "";
  const sentence = /^.*?[.!?](?=\s+[\p{Lu}`*"(]|\s*$)/u.exec(line)?.[0] ?? line;
  const first = [sentence, line].find(isWhole);
  // A line that is no text by itself, such as a fence of code, stays with what it belongs to.
  const title = plain(first ?? line);
  if (first === undefined || title === "")
    return { title: title === "" ? "Finding" : title, rest: text || undefined };
  return { title, rest: text.slice(first.length).trim() || undefined };
}
