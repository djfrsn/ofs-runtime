/**
 * What a command that is still running wrote last, and what the agent thinks at this moment, for a
 * reader of the running turn (docs/harness.md, "While a turn runs"). The secrets of a result are
 * found in the whole of it, which is not there yet. So of a command only whole lines are given, with
 * what came before them read too, and none once a private key began; of a thought only whole words.
 */

/** How much of what was written is held, in characters: far more than is given. */
const HELD = 8192;
const LINES = 8;
const LONGEST_LINE = 400;

const KEY = /-----BEGIN /;

/** A text that is still being written, up to its last whole word: half of a secret would not be found. */
export function wholeWords(
  text: string,
  hide: (text: string) => string,
): string {
  return hide(text.replace(/\S+$/, "")).trimEnd();
}

export class LiveTail {
  private text = "";
  /** The beginning of the line that comes next is not held. */
  private broken = false;
  private closed = false;

  add(piece: string): void {
    this.text += piece;
    this.closed ||= KEY.test(this.text);
    if (this.text.length > HELD) {
      this.text = this.text.slice(-HELD);
      this.broken = true;
    }
    if (!this.broken) return;
    const end = this.text.indexOf("\n");
    this.text = end < 0 ? "" : this.text.slice(end + 1);
    this.broken = end < 0;
  }

  /** The last whole lines, their secrets replaced by `hide`; undefined for none. */
  newest(hide: (text: string) => string): string | undefined {
    const end = this.text.lastIndexOf("\n");
    if (this.closed || end < 0) return undefined;
    const lines = hide(this.text.slice(0, end))
      .split("\n")
      // A line that was written over (a bar of progress) is as it was last.
      .map((line) => line.trimEnd().split("\r").at(-1) ?? "")
      .map((line) =>
        line.length > LONGEST_LINE ? `${line.slice(0, LONGEST_LINE)}…` : line,
      );
    const newest = lines.slice(-LINES).join("\n");
    return newest.trim() === "" ? undefined : newest;
  }
}
