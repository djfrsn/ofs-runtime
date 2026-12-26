/**
 * The name of a task nobody named, made from its request at its start with no model
 * (1130, docs/cli.md "ofs run"). It is the request's first statement as plain text:
 *
 * 1. Lines without words are passed over: blank ones, HTML comments, blocks of code between
 *    fences, rules, and lines that hold only addresses, code, pictures or HTML tags.
 * 2. The first line with words begins the statement, without the marks of a heading, a list or a
 *    quotation. The line after it belongs to it only when it has words too and goes on in lower
 *    case, a wrapped line, and never to a heading.
 * 3. A sentence that says who asked ("Asked for by the owner on Monday.") is passed over when
 *    more follows it. After a colon in it, what follows the colon is taken. A line or a sentence
 *    of one word ("Summary", "Hi!") is the name only when nothing after it can be.
 * 4. The statement ends with its first sentence, and loses its closing full stop or colon.
 * 5. One longer than 80 characters is cut after a word and ends in an ellipsis.
 */
import { NOT_ONE_LINE } from "./gate-note-types.js";

/** The longest derived name, in characters, its ellipsis included. */
const DERIVED_MAX = 80;
/** A cut leaves at least this much: before that, a word is cut in two instead. */
const CUT_LEAST = 40;
/** How much of a paragraph is read: far more than a name holds. */
const READ_MAX = 2000;

/** Stands for a span of code, by its number, while the text around it is read. */
const CODE = /\ue000(\d+)\ue001/g;

const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
const FENCE = /^(?:`{3,}|~{3,})/;
const RULE = /^(?:[-*_=]\s*){3,}$/;
/** A line of nothing but HTML tags. */
const TAGS = /^(?:<[^<>]+>\s*)+$/;
/** What a line may begin with: a quotation, a heading, a list, a box to tick. */
const LINE_MARK = /^(?:>\s*|#{1,6}\s+|[-*+]\s+|\d{1,4}[.)]\s+|\[[ xX]\]\s+)/;
const PICTURE = /!\[[^\]]*\]\([^)\s]*\)/g;
const LINK = /\[([^[\]]+)\]\([^()\s]*\)/g;
const ADDRESS = /<?\bhttps?:\/\/\S+/gi;
/** The scripts that put no space between words, as they stand in a character class. */
const UNSPACED = ["Han", "Hira", "Kana", "Thai", "Lao", "Khmr", "Mymr"]
  .map((script) => `\\p{scx=${script}}`)
  .join("");
/**
 * Not the marks of a file's name: `__init__.py`, `*.log`. In a script without spaces the next word
 * follows the closing `**` or `~~` at once.
 */
const STRONG = new RegExp(
  String.raw`(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1(?:(?!\.?[\p{L}\p{N}])|(?<!_)(?=[${UNSPACED}]))`,
  "gu",
);
const EMPHASIS =
  /(?<![\p{L}\p{N}*_])([*_])(?=[^\s*_])([^*_]+)(?<=\S)\1(?![\p{L}\p{N}*_])/gu;
/** The end of a sentence: its mark, perhaps a closing quote, and then a space. */
const SENTENCE_END = /[.!?]["”’»)]*\s/g;
/** Words that hold a full stop and end no sentence. */
const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|cf|vs|approx)\.$/i;
/** A label or a greeting: one word, perhaps with hyphens, in a script that puts spaces between words. */
const ONE_WORD = new RegExp(
  String.raw`^(?!.*[${UNSPACED}])\p{L}[\p{L}\p{M}]*(?:-[\p{L}\p{M}]+)*[.:!,]?$`,
  "u",
);
/** Who asked, which is not what for. */
const WHO_ASKED = /^(?:asked(?: for)?|requested|reported|suggested) by\b/i;

/** The lines a name can be made of; one it cannot, and a block of code, is an empty line. */
function linesOf(request: string): string[] {
  const out: string[] = [];
  let fence: string | undefined;
  for (const raw of request.replace(COMMENT, "\n").split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    const mark = FENCE.exec(line)?.[0];
    if (fence !== undefined) {
      if (mark?.startsWith(fence) === true) fence = undefined;
      continue;
    }
    if (mark === undefined)
      out.push(RULE.test(line) || TAGS.test(line) ? "" : line);
    else {
      fence = mark;
      out.push("");
    }
  }
  return out;
}

/** A line without the marks it begins with, however many: `> - [ ] text`. */
function unmarked(line: string): string {
  let text = line;
  for (let mark = LINE_MARK.exec(text); mark; mark = LINE_MARK.exec(text))
    text = text.slice(mark[0].length);
  return text;
}

/** Whether the text says something: a letter outside its code and its addresses. */
const hasWords = (text: string): boolean =>
  /\p{L}/u.test(
    text
      .replace(/`+[^`]*`+/g, " ")
      .replace(PICTURE, " ")
      .replace(LINK, "$1")
      .replace(ADDRESS, " "),
  );

/** Each stretch of lines that begins with words, joined to one line; the first is tried first. */
function* statements(request: string): Generator<string> {
  let open = "";
  let heading = false;
  for (const line of linesOf(request)) {
    const goesOn = /^\p{Ll}/u.test(line) && hasWords(line);
    if (open !== "" && !heading && goesOn) {
      if (open.length < READ_MAX) open += ` ${line.slice(0, READ_MAX)}`;
      continue;
    }
    if (open !== "") yield open;
    const text = unmarked(line).slice(0, READ_MAX);
    open = hasWords(text) ? text : "";
    heading = line.startsWith("#");
  }
  if (open !== "") yield open;
}

/** The first sentence of `text`, and what comes after it. */
function splitSentence(text: string): [string, string] {
  for (const end of text.matchAll(SENTENCE_END)) {
    const at = end.index + end[0].length;
    const sentence = text.slice(0, at).trim();
    if (!ABBREVIATION.test(sentence)) return [sentence, text.slice(at).trim()];
  }
  return [text, ""];
}

/** Without the quotation marks around it, also when the closing one went with a later sentence. */
function unquoted(text: string): string {
  const inside = /^["“«]([^"”»]*)["”»]?$/.exec(text)?.[1];
  return inside === undefined ? text : inside.trim();
}

/** The first sentence that says more than one word or who asked; empty when only the latter is there. */
function toldBy(text: string): string {
  const [sentence, rest] = splitSentence(text);
  if (ONE_WORD.test(sentence) && hasWords(rest))
    return toldBy(rest) || sentence;
  if (!WHO_ASKED.test(sentence)) return sentence;
  const colon = /:\s+/.exec(sentence);
  if (colon === null) return hasWords(rest) ? toldBy(rest) : "";
  const said = sentence.slice(colon.index + colon[0].length);
  return hasWords(said) ? said : "";
}

/** `text` without the marks of Markdown; a span of code keeps its text. */
function plainSentence(text: string): string {
  const codes: string[] = [];
  const read = text
    .replace(/[\ue000\ue001]/g, " ")
    .replace(/(`+)([^`]+)\1/g, (_, _mark, code: string) => {
      codes.push(code.trim());
      return `\ue000${codes.length - 1}\ue001`;
    })
    .replace(PICTURE, " ")
    .replace(LINK, "$1")
    .replace(STRONG, "$2")
    .replace(EMPHASIS, "$2")
    .replace(/\s+/g, " ")
    .trim();
  return unquoted(toldBy(read))
    .replace(/(?<!\.)[.:]$|\s+#+$/, "")
    .replace(CODE, (_, at: string) => codes[Number(at)] ?? "")
    .trim();
}

/** `text` cut after a word to the longest a derived name may be. */
function cut(text: string): string {
  const characters = [...text];
  if (characters.length <= DERIVED_MAX) return text;
  // The space after a word that just fits is looked at too.
  const space = characters.slice(0, DERIVED_MAX).lastIndexOf(" ");
  const at = space < CUT_LEAST ? DERIVED_MAX - 1 : space;
  const kept = characters.slice(0, at).join("");
  return `${kept.replace(/[\s,;:.(–—-]+$/, "")}…`;
}

/** The name `request` gives its task; undefined when it says nothing a name can be made of. */
export function derivedName(request: string): string | undefined {
  const oneLine = new RegExp(NOT_ONE_LINE.source, "gu");
  let word: string | undefined;
  for (const statement of statements(request)) {
    const name = plainSentence(statement.replace(oneLine, " "));
    if (ONE_WORD.test(name)) word ??= name;
    else if (/\p{L}/u.test(name)) return cut(name);
  }
  return word === undefined ? undefined : cut(word);
}
