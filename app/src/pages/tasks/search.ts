/** The one way a search of tasks reads what was typed. */

/** A phrase in quotation marks, whose end may not be typed yet, or what stands between spaces. */
const PARTS = /["“”]([^"“”]*)["“”]?|[^\s"“”]+/g;

/** A hyphen and an underscore read as a space. */
const spaced = (text: string) => text.replace(/[-_ ]+/g, " ");

/**
 * Whether a task's words, in lower case with one thing on a line, hold all that `typed` asks for:
 * each word in any order, and each phrase in quotation marks as it is written. Words typed with a
 * hyphen or an underscore between them stand side by side in the task, whatever parts them there:
 * `t-wj6` is the start of an id, and not every task with a "t" and a "wj6".
 */
export function searchFor(typed: string): (words: string) => boolean {
  const parts: string[] = [];
  const phrases: string[] = [];
  for (const [part, phrase] of typed.toLowerCase().matchAll(PARTS)) {
    if (phrase === undefined) parts.push(spaced(part).trim());
    else phrases.push(phrase);
  }
  return (words) => {
    const text = spaced(words);
    return (
      parts.every((part) => text.includes(part)) &&
      phrases.every((phrase) => words.includes(phrase))
    );
  };
}
