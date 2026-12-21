/**
 * How wide a text is in a terminal, and cutting one to a width (D-command-width-1).
 *
 * A terminal draws most characters in one cell, the characters Unicode gives the East Asian
 * **Wide** and **Fullwidth** classes and the pictographs in two, and a combining mark or a
 * zero-width character in none. `ofs show <task> --times` cuts a command to a width, and counting
 * its characters would leave a line of Japanese, or one of check marks and stars, twice as wide as
 * the screen, so the count here is of **cells**.
 *
 * `WIDE` is the Wide and Fullwidth set of Unicode with the pictograph blocks taken whole
 * (`1F300-1F64F`, `1F680-1F6FF`, `1F900-1F9FF`, `1FA70-1FAFF`) rather than listed character by
 * character. Where that errs it errs towards two cells, which cuts a line early rather than
 * letting it wrap; a character in neither table counts as one cell.
 */

/** Characters a terminal draws in two cells (East Asian Wide and Fullwidth, and pictographs). */
const WIDE =
  /^[ᄀ-ᅟ⌚-⌛〈-〉⏩-⏬⏰⏳◽-◾☔-☕♈-♓♿⚓⚡⚪-⚫⚽-⚾⛄-⛅⛎⛔⛪⛲-⛳⛵⛺⛽✅✊-✋✨❌❎❓-❕❗➕-➗➰➿⬛-⬜⭐⭕⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏ꥠ-꥿가-힣豈-﫿︐-︙︰-﹯！-｠￠-￦\u{16FE0}-\u{16FE4}\u{17000}-\u{18CD5}\u{1B000}-\u{1B2FB}\u{1F004}\u{1F0CF}\u{1F18E}\u{1F191}-\u{1F19A}\u{1F200}-\u{1F2FF}\u{1F300}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F7E0}-\u{1F7EB}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{20000}-\u{3FFFD}]$/u;

/**
 * Characters a terminal draws in no cell at all: combining marks (variation selectors among
 * them), format characters (the zero-width joiner and the marks of writing direction) and the
 * zero-width space. One alternative each, not a class: `cells` is given one character at a time.
 */
const ZERO = /^(?:\p{Mn}|\p{Me}|\p{Cf}|​)$/u;

/** How many cells one character takes: 0, 1 or 2. */
function cells(character: string): number {
  if (ZERO.test(character)) return 0;
  return WIDE.test(character) ? 2 : 1;
}

/** How many cells `text` takes in a terminal. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const character of text) width += cells(character);
  return width;
}

/**
 * `text` cut to at most `width` cells, with `…` (one cell) in place of what was cut; the text
 * itself when it already fits. The cut falls between characters, never inside one, and a
 * character that would straddle the width is left out rather than halved.
 */
export function cutToWidth(text: string, width: number): string {
  if (displayWidth(text) <= width) return text;
  const room = Math.max(0, width - 1);
  let taken = "";
  let used = 0;
  for (const character of text) {
    const next = cells(character);
    if (used + next > room) break;
    taken += character;
    used += next;
  }
  return `${taken}…`;
}
