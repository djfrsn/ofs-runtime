/**
 * What the layout of a blueprint gives, and the sizes it is drawn in. One unit is one pixel at a
 * zoom of 100%.
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Box extends Point {
  readonly w: number;
  readonly h: number;
}

/** Where a stage that starts on its own goes next: beside its name, or in lines under it. */
export interface NextWords {
  readonly beside: boolean;
  readonly lines: readonly string[];
}

/** What a closed scope or group says of the stages it holds. */
export interface BlockWords {
  readonly stages: number;
  /** A person decides at one of them. */
  readonly decides: boolean;
  /** How many there are stands beside its name, not under it. */
  readonly beside: boolean;
}

/** The label of a stage that stands in no box of its group, over its card. */
interface DrawnTag {
  readonly lines: readonly string[];
  /** How far from the card's left edge it begins, and how much room it has over the card. */
  readonly x: number;
  readonly h: number;
}

export interface DrawnNode extends Box {
  /** `start:root`, `end:root`, `stage:<name>`, or `group:<its first stage>`. */
  readonly id: string;
  /**
   * `scope` is a stage that holds others: a box around them, or a card while it is closed. A
   * `group` is drawn in the same two ways and is no stage: a label in the file makes it.
   */
  readonly kind: "start" | "end" | "stage" | "scope" | "group";
  /** The scope it stands in: `root`, or the name of a scope stage. */
  readonly scope: string;
  /** The stage's name; of a start and an end none. */
  readonly stage?: string | undefined;
  /** Its name, in the lines it is drawn in. */
  readonly name: readonly string[];
  /** Beside the path: a smaller card. */
  readonly small: boolean;
  /** A scope or a group drawn as a box around what it holds. */
  readonly open: boolean;
  /** The stages a group holds. */
  readonly members?: readonly string[] | undefined;
  readonly tag?: DrawnTag | undefined;
  /** How far from its left edge the name of a box begins: clear of the path's line. */
  readonly inset: number;
  readonly next?: NextWords | undefined;
  /** Of a scope or a group drawn as a card. */
  readonly block?: BlockWords | undefined;
  /** Its marks have a line under the name, which needs the whole width. */
  readonly marksUnder: boolean;
}

export interface DrawnLine {
  readonly id: string;
  /** The routes that take it: several from one stage to another share a line. */
  readonly routes: readonly string[];
  /** `other` is drawn only when it is asked for: with its stage, or with all of them. */
  readonly look: "path" | "detour" | "other";
  /** Every route of it is taken only at a visit limit. */
  readonly dashed: boolean;
  /** What it leads to, by scope: lines to one place share a part of their way. */
  readonly to: string;
  /** A line of straight parts, each along one axis; the arrow is at the last point. */
  readonly points: readonly Point[];
}

export interface Drawing {
  readonly width: number;
  readonly height: number;
  /** A scope before what it holds; otherwise as a task meets them, for the keyboard. */
  readonly nodes: readonly DrawnNode[];
  readonly lines: readonly DrawnLine[];
  /** Over the stages that start on their own, one for each scope that has some. */
  readonly headings: readonly Point[];
}

/** Every size of the drawing, at 100%. */
export const METRICS = {
  /** A stage of the path, and a smaller one beside it: how wide, and how high with one line. */
  cardW: 268,
  cardH: 46,
  smallW: 178,
  smallH: 40,
  /** The path of a scope that stands beside the path. */
  besideW: 208,
  /** The strip that says a person decides, and one more line of a name or of where it goes. */
  strip: 34,
  line: 18,
  /** A start and an end. */
  pillW: 88,
  pillH: 32,
  /** A scope that is closed; of one that is open its head, and the room around its stages. */
  closedH: 56,
  head: 34,
  pad: 12,
  foot: 12,
  /** Between two stages of the path, and between two rows beside it. */
  step: 26,
  /** From a stage of the path down to a row beside it, and from that to the next of the path. */
  rowTop: 22,
  rowFoot: 24,
  /** In a narrow window: from a stage to a detour under it. */
  close: 14,
  /** From the path to what stands beside it, and between two of those side by side. */
  beside: 48,
  column: 14,
  /** Between two lines that run side by side, and to the first from the cards or a scope's frame. */
  lane: 12,
  firstLane: 14,
  /** The same in a narrow window. */
  closeLane: 6,
  firstCloseLane: 12,
  /** Between two lines that run under a row of detours, and from the row to the first. */
  channel: 6,
  firstChannel: 10,
  /** In a narrow window: how far a detour is set in, and where the path's line runs. */
  indent: 44,
  rail: 22,
  /** Stages that start on their own: from what is above, their heading, and between two. */
  apart: 44,
  heading: 26,
  between: 10,
  /** The label over a stage outside its group: a line of it, and from it to the card. */
  tagLine: 16,
  tagGap: 2,
  /** Around the whole drawing, and at the sides of one in a narrow window. */
  around: 8,
  closeAround: 4,
  /** What a card in a narrow window leaves free at each side at the least. */
  sideRoom: 12,
  /** The least and the most a card is wide in a narrow window. */
  leastW: 176,
  mostW: 420,
} as const;

/** One decimal: short numbers, and the same ones each time. */
export const round = (value: number): number => Math.round(value * 10) / 10;

export const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const contains = (outer: Box, inner: Box): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.w <= outer.x + outer.w &&
  inner.y + inner.h <= outer.y + outer.h;
