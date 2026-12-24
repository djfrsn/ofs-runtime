import type { Browser } from "playwright";

/** The height of what is under the picture: the caption, and room for the player's controls. */
export const BAR: number;

/** The last lines of what a program said, each of them whole. */
export function lastLines(said: string): string;

interface Captioned {
  caption: string;
  criterion?: string;
  missing?: string;
  /** The step's first and last picture. */
  first?: number;
  last?: number;
}

export function drawCaptions(
  browser: Browser,
  steps: readonly Captioned[],
  dir: string,
): Promise<string[]>;

export function captionEach(
  steps: readonly Captioned[],
  files: readonly string[],
  dir: string,
): void;

/** The recording of `dir/pictures` and `dir/captions`; no videos when neither way made one. */
export function encode(what: {
  browser: Browser;
  dir: string;
  rate: number;
  motion: boolean;
  /** Bytes for all of it. */
  room: number;
  /** By this machine's clock, in ms. */
  ends: number;
}): Promise<{
  by?: string;
  videos: { file: string; type: string; rate: number; slower: number }[];
  dropped: number;
  notes: string[];
}>;
