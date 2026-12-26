/**
 * The words on a card, broken into the lines that hold them. Letters are counted and never
 * measured, so the same blueprint is drawn the same way in every browser: a name is set in the
 * monospace face, whose letters are as wide as each other.
 */
import { type BlockWords, METRICS, type NextWords } from "./geometry.ts";

/** A letter of a name on a card of the path, on a smaller one, and of the quiet words. */
const LETTER = { card: 8.1, small: 7.5, quiet: 6.9 } as const;
/** A letter of the name of a scope or a group, on its card and on the head of its box. */
const BLOCK = { card: 7.9, head: 7.2 } as const;
/** Around a name: from the card's edge to its first letter, and from the last to the edge. */
const BEFORE = { card: 47, small: 39 } as const;
const AFTER = { card: 12, small: 10 } as const;
/** The mark of a task at the stage, which comes after the drawing: its place is kept. */
const NOW = 30;
/** The arrow before where a stage goes next, with the space around the words. */
const ARROW = 25;

/** On a closed scope or group: before its name, the button at the end, a hand, and the note. */
const EDGE = 12;
const BUTTON = 35;
const HAND = 24;
const APART = 9;

/** On the head of a box: the icon before a scope's name, and the one after a name that closes it. */
export const HEAD_ICON = 21;
export const CLOSE_ICON = 24;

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

/** What the card of a stage says at `width`, and in how many lines. */
export function cardWords(card: {
  readonly width: number;
  readonly small: boolean;
  readonly name: string;
  readonly counts: readonly number[];
  /** A strip under the name holds the mark of a task, so the line of the name keeps no place. */
  readonly strip: boolean;
  readonly next: readonly string[];
}): CardWords {
  const size = card.small ? "small" : "card";
  const letter = LETTER[size];
  const whole = card.width - BEFORE[size] - AFTER[size];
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

/** The words of a closed scope or group, and how much higher its card is for a longer name. */
interface ClosedWords extends CardWords {
  readonly block: BlockWords;
}

/** What the card of a closed scope or group says at `width`: its name, and how many it holds. */
export function blockWords(card: {
  readonly width: number;
  readonly name: string;
  readonly counts: readonly number[];
  readonly stages: number;
  /** A person decides at a stage it holds: a hand says so. */
  readonly decides: boolean;
  /** Tasks may be under way in it and wait in it at once: a mark for each. */
  readonly marks: 1 | 2;
  /** Where it goes next, when it starts on its own. */
  readonly next: readonly string[];
}): ClosedWords {
  const whole = card.width - EDGE - BUTTON;
  const room =
    whole -
    marksRoom(card.counts) -
    card.marks * NOW -
    (card.decides ? HAND : 0);
  const longest = Math.max(...card.name.split(" ").map((word) => word.length));
  // As on a stage's card, a word is not broken while the marks can stand under it.
  const marksUnder = longest * BLOCK.card > room;
  const name = wrapped(card.name, (marksUnder ? whole : room) / BLOCK.card);
  const note = `${card.stages} stages`.length * LETTER.quiet;
  const oneLine = card.name.length * BLOCK.card + APART + note;
  const beside = !marksUnder && name.length === 1 && oneLine <= room;
  const words = card.next.join(", ");
  const nextBeside =
    beside && oneLine + ARROW + words.length * LETTER.quiet <= room;
  const under =
    words === "" || nextBeside
      ? []
      : wrapped(words, (whole - ARROW) / LETTER.quiet);
  // What stands under the name begins a line of its own, so the note does too.
  const noteBeside = beside && under.length === 0;
  const lines =
    name.length + (noteBeside ? 0 : 1) + under.length + (marksUnder ? 1 : 0);
  return {
    name,
    block: {
      stages: card.stages,
      decides: card.decides,
      beside: noteBeside,
    },
    next:
      words === ""
        ? undefined
        : { beside: nextBeside, lines: nextBeside ? [words] : under },
    marksUnder,
    // The card is high enough for two lines.
    more: Math.max(0, lines - 2) * METRICS.line,
  };
}

/** The name on the head of an open box, in the lines `room` holds. */
export const headWords = (name: string, room: number): string[] =>
  wrapped(name, room / BLOCK.head);

/** How wide the longest word of a name is on the head of a box. */
export const headWord = (name: string): number =>
  Math.max(...name.split(" ").map((word) => word.length)) * BLOCK.head;

/** The label over a card, in the lines `room` holds. */
export const tagWords = (label: string, room: number): string[] =>
  wrapped(label, room / LETTER.quiet);

/** What stands at the end of the head: the marks, and the space after them. */
export const headEnd = (counts: readonly number[]) =>
  marksRoom(counts) + NOW + 12;
