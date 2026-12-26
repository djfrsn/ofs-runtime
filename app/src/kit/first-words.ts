/** More than a line has room for, and little enough for a page with many of them. */
const MOST = 200;

/**
 * The first words of a Markdown text on one line, without its marks: what stands for the text in a
 * row that is closed. It is drawn as words, never as markup.
 */
export const firstWords = (text: string, most = MOST): string =>
  text
    .slice(0, 4 * most)
    // The fence of a block of code, then what a line of a list, a quote or a heading begins with.
    .replaceAll(/^\s*(?:```|~~~).*$/gm, "")
    .replaceAll(/^\s*(?:(?:[#>]+|[-*+]|\d+[.)])\s+)+/gm, "")
    .replaceAll(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replaceAll(/\*\*|__|`/g, "")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, most);
