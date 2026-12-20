/**
 * Text an agent wrote, as it may appear in the description of a pull request (docs/delivery.md).
 *
 * The description's shape is the runtime's claim about the task: the sections, the links a reader
 * follows and the ticked boxes of the test plan are all written from what the runtime checked or
 * ran itself. So every piece of text an agent supplies — the summary, the approach, a key
 * function's reason, a review finding — goes through here first, and comes out unable to open or
 * close a section, write a heading, forge a checkbox, make a link, carry an HTML tag or notify a
 * person.
 */

/** A mention of a person: an at-sign that starts a word, followed by a name. */
const MENTION = /(^|[^\w@/])@([A-Za-z0-9])/g;

/** The characters a renderer reads as markup within a line, written as entities. */
const MARKUP = new Map([
  ["<", "&lt;"],
  [">", "&gt;"],
  ["[", "&#91;"],
  ["]", "&#93;"],
]);

/**
 * What a line may start with and open or close a block: a heading, a fenced block (which would
 * swallow everything after it), a thematic break or the underline that makes the line above a
 * heading.
 */
const BLOCK_START = /^(?:#{1,6}(?=\s|$)|`{3,}|~{3,})/;
const BREAK_LINE = /^(?:[-=_*] *){3,}$/;
/** One `=` or `-`, or two, is already the underline that makes the line above a heading. */
const UNDERLINE = /^(?:=+|-+)[ \t]*$/;

/**
 * What a renderer turns into a link without any Markdown around it: a bare address and a host
 * that starts with `www.`. Their punctuation is written as entities, so a reader sees the
 * address and nothing is clickable that the runtime did not build.
 */
const AUTOLINK = /(^|[^A-Za-z0-9+.-])([A-Za-z][A-Za-z0-9+.-]*):\/\//g;
const AUTOLINK_HOST = /(^|[^A-Za-z0-9.])(www)\./gi;

/** The numeric entity of a character: a reader sees the character, a renderer no markup. */
function entity(ch: string): string {
  return `&#${ch.codePointAt(0) ?? 0};`;
}

/** Text without the characters a renderer or a terminal acts on; a tab and a line break stay. */
function withoutControls(text: string): string {
  return [...text]
    .filter((ch) => {
      if (ch === "\n" || ch === "\t") return true;
      const code = ch.codePointAt(0) ?? 0;
      return code > 0x1f && code !== 0x7f;
    })
    .join("");
}

/** Every character a renderer reads as markup inside a line, as an entity. */
function withoutMarkup(text: string): string {
  return text.replace(/[<>[\]]/g, (ch) => MARKUP.get(ch) ?? ch);
}

/** Text in which no bare address is turned into a link by the renderer. */
function withoutAutolinks(text: string): string {
  return text
    .replace(AUTOLINK, "$1$2:&#47;&#47;")
    .replace(AUTOLINK_HOST, "$1$2&#46;");
}

/** One line that would start a block, with its first character written as an entity. */
function withoutBlockStart(line: string): string {
  const match = /^([ \t]*)(.*)$/.exec(line);
  const space = match?.[1] ?? "";
  const rest = match?.[2] ?? "";
  const starts =
    BLOCK_START.test(rest) || BREAK_LINE.test(rest) || UNDERLINE.test(rest);
  if (rest === "" || !starts) return line;
  return `${space}${entity(rest.slice(0, 1))}${rest.slice(1)}`;
}

/**
 * Text an agent wrote, as it may appear in a description: at most `max` characters of it, with no
 * HTML tag, no link, no checkbox, no heading, no fence, no break and no mention of a person.
 * The limit is applied to the text as the agent wrote it, so escaping never costs a reader part
 * of a sentence. For the outputs of a delivering stage it is the limit the stage's output schema
 * already set, so nothing is cut here; text no schema limits goes through `escapeAsCutLine`.
 */
export function escapeForDescription(text: string, max: number): string {
  const plain = withoutControls(text.replace(/\r\n?/g, "\n")).trim();
  const escaped = withoutAutolinks(withoutMarkup(plain.slice(0, max))).replace(
    MENTION,
    "$1$2",
  );
  return escaped.split("\n").map(withoutBlockStart).join("\n").trim();
}

/** Text an agent wrote as one line of the description: a key function's reason, a place. */
export function escapeAsLine(text: string, max: number): string {
  return escapeForDescription(text.replace(/\s+/g, " "), max);
}

/**
 * One line of text that no output schema limits — a review finding's description — cut at `max`
 * characters of what the agent wrote, and ending in `…` when it was cut. A cut without a mark
 * reads as the whole sentence, and a reader of a pull request cannot see that more was said.
 */
export function escapeAsCutLine(text: string, max: number): string {
  const flat = withoutControls(text.replace(/\s+/g, " ")).trim();
  const line = escapeForDescription(flat, max);
  return flat.length > max ? `${line}…` : line;
}

/**
 * The pull request's title, from the title the stage returned: one line, no control character,
 * no mention of a person, and at most `max` characters. It is an argument of `gh`, never part of
 * a command line and never Markdown, so nothing else has to be escaped in it.
 */
export function deliveryTitle(text: string, max: number): string {
  return withoutControls(text.replace(/\s+/g, " "))
    .replace(MENTION, "$1$2")
    .trim()
    .slice(0, max);
}

/**
 * Text of the runtime's own (a check's command, a path it verified) inside a code span: a
 * backtick would end the span, so it cannot be in one.
 */
export function codeSpan(text: string): string {
  return `\`${text.replace(/\s+/g, " ").replace(/`/g, "'").trim()}\``;
}
