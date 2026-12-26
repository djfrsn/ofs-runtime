/**
 * The words on a card, broken into the lines that hold them. Letters are counted and never
 * measured, so the same blueprint is drawn the same way in every browser: a name is set in the
 * monospace face, whose letters are as wide as each other.
 */
import { METRICS, type NextWords } from "./geometry.ts";

/** A letter of a name on a card of the path, on a smaller one, and of the quiet words. */
const LETTER = { card: 7.9, small: 7.3, quiet: 6.9 } as const;
/** Around a name: from the card's edge to its first letter, and from the last to the edge. */
const BEFORE = { card: 46, small: 38 } as const;
const AFTER = 11;
/** The mark of a task at the stage, which comes after the drawing: its place is kept. */
const NOW = 30;
/** The arrow before where a stage goes next, with the space around the words. */
const ARROW = 26;

/** The button that opens a scope or closes it, with the space before it. */
const BUTTON = 44;

/** `text` in lines of at most `most` letters: at its spaces, and inside a word that is longer. */
function wrapped(text: string, most: number): string[] {
  const room = Math.max(4, Math.floor(most));
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const joined = line === "" ? word : `${line} ${word}`;
    if (joined.length <= room) {
      line = joined;
      continue;
    }
    if (line !== "") lines.push(line);
    let rest = word;
    while (rest.length > room) {
      lines.push(rest.slice(0, room));
      rest = rest.slice(room);
    }
    line = rest;
  }
  return line === "" ? lines : [...lines, line];
}

/** The marks of a card that are there from the start: an icon with a count each. */
const marksRoom = (counts: readonly number[]) =>
  counts
    .filter((count) => count > 0)
    .reduce((sum, count) => sum + 25 + 8 * String(count).length, 0);

export interface CardWords {
  readonly name: readonly string[];
  readonly next?: NextWords | undefined;
  /** The marks stand in a line under the name. */
  readonly marksUnder: boolean;
  /** How much higher than a card of one line. */
  readonly more: number;
}

/** What a card of `width` says, and in how many lines. */
export function cardWords(card: {
  readonly width: number;
  readonly small: boolean;
  readonly name: string;
  readonly counts: readonly number[];
  /** A strip under the name holds the mark of a task, so the line of the name keeps no place. */
  readonly strip: boolean;
  readonly next: readonly string[];
  /** What a closed scope keeps for the button that opens it. */
  readonly button: boolean;
}): CardWords {
  const size = card.small ? "small" : "card";
  const letter = LETTER[size];
  const whole = card.width - BEFORE[size] - AFTER - (card.button ? BUTTON : 0);
  const room = whole - marksRoom(card.counts) - (card.strip ? 0 : NOW);
  const words = card.next.join(", ");
  const beside =
    card.name.length * letter + ARROW + words.length * LETTER.quiet;
  if (card.next.length > 0 && beside <= room)
    return {
      name: [card.name],
      next: { beside: true, lines: [words] },
      marksUnder: false,
      more: 0,
    };
  // A word is broken only where the whole card has no room for it: the marks give way first.
  const longest = Math.max(...card.name.split(" ").map((word) => word.length));
  const marksUnder = room < whole && longest * letter > room;
  const name = wrapped(card.name, (marksUnder ? whole : room) / letter);
  const lines =
    card.next.length === 0
      ? []
      : wrapped(words, (whole - ARROW) / LETTER.quiet);
  return {
    name,
    next: lines.length === 0 ? undefined : { beside: false, lines },
    marksUnder,
    more:
      (name.length - 1 + lines.length + (marksUnder ? 1 : 0)) * METRICS.line,
  };
}

/** The name on the head of an open scope, in the lines `room` holds. */
export const headWords = (name: string, room: number): string[] =>
  wrapped(name, room / LETTER.small);

/** The label over a card, in the lines `room` holds. */
export const tagWords = (label: string, room: number): string[] =>
  wrapped(label, room / LETTER.quiet);

/** What a closed group keeps beside its name: the marks of its tasks, a hand, and the icon. */
const GROUP_END = 2 * NOW + 48;

/** The name of a closed group on a card of `width`. */
export const groupWords = (name: string, width: number): string[] =>
  wrapped(name, (width - 2 * AFTER - GROUP_END) / LETTER.small);

/** What stands at the end of the head: the marks, and the button that closes it. */
export const headEnd = (counts: readonly number[]) =>
  marksRoom(counts) + NOW + BUTTON + 6;
