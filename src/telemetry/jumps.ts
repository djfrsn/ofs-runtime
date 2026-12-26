/**
 * When the memory of a process jumped (docs/telemetry.md). One rule: the least that the process held
 * in the five minutes that begin a minute after a moment is more than a fifth above the most it held
 * in the five minutes up to that moment. So a rise that takes at most a minute and stays is a jump;
 * one that a garbage collection takes back is not, and neither is a slow one. No store and no
 * operation is known here.
 */
import { type MemorySample, SAMPLE_MS } from "./memory.js";

const MINUTE_MS = 60_000;

/** By how much the memory has to rise, as a share of what it was. */
const SHARE = 0.2;
/** In how short a time. */
const WITHIN_MS = MINUTE_MS;
/** For how long before and after it is looked at. */
const BESIDE_MS = 5 * MINUTE_MS;

/** Samples further apart than this have some missing between them. */
export const HOLE_MS = 3 * SAMPLE_MS;

/** A time without samples. */
export interface Hole {
  from: number;
  /** Absent while it lasts. */
  to?: number;
}

export interface Jump {
  /** The last sample before the rise. */
  from: MemorySample;
  /** The first sample after it. */
  to: MemorySample;
  /** The most that was resident in the five minutes before, in bytes. */
  before: number;
  /** The least that was resident in the five minutes that began a minute later. */
  after: number;
}

/** The samples in pieces without a hole. A rise next to a hole is not judged: nobody saw it. */
function unbroken(samples: readonly MemorySample[]): MemorySample[][] {
  const pieces: MemorySample[][] = [];
  let last = -Infinity;
  for (const sample of samples) {
    if (sample.at - last > HOLE_MS) pieces.push([]);
    pieces.at(-1)?.push(sample);
    last = sample.at;
  }
  return pieces;
}

/** Where samples are missing between the first and the last. */
export const holesIn = (samples: readonly MemorySample[]): Hole[] =>
  unbroken(samples).flatMap(([first], index, pieces) => {
    const before = pieces[index - 1]?.at(-1);
    return before === undefined || first === undefined
      ? []
      : [{ from: before.at, to: first.at }];
  });

/** A part of a piece that moves on with the moment that is looked at. */
class Window {
  private readonly piece: readonly MemorySample[];
  private first = 0;
  private next = 0;

  constructor(piece: readonly MemorySample[]) {
    this.piece = piece;
  }

  /** What was resident at each sample from `from` to `to`, which only go up from call to call. */
  between(from: number, to: number): number[] {
    const { piece } = this;
    while ((piece[this.first]?.at ?? Infinity) < from) this.first += 1;
    while ((piece[this.next]?.at ?? Infinity) <= to) this.next += 1;
    return piece.slice(this.first, this.next).map(({ rss }) => rss);
  }
}

/** The rise around `moment`, as narrow as the samples show it. */
function jumpAt(
  piece: readonly MemorySample[],
  { moment, before, after }: { moment: number; before: number; after: number },
): Jump[] {
  const end = piece.findIndex(({ at, rss }) => at > moment && rss >= after);
  const from = piece.slice(0, end).findLast(({ rss }) => rss <= before);
  const to = piece[end];
  return from === undefined || to === undefined
    ? []
    : [{ from, to, before, after }];
}

function jumpsOf(piece: readonly MemorySample[]): Jump[] {
  const start = (piece[0]?.at ?? 0) + BESIDE_MS;
  const end = (piece.at(-1)?.at ?? 0) - WITHIN_MS - BESIDE_MS;
  const earlier = new Window(piece);
  const later = new Window(piece);
  const found: { moment: number; before: number; after: number }[] = [];
  /** Whether the sample before this one was at the same rise. */
  let same = false;
  for (const { at: moment } of piece) {
    if (moment < start || moment > end) continue;
    const before = Math.max(...earlier.between(moment - BESIDE_MS, moment));
    const next = moment + WITHIN_MS;
    const after = Math.min(...later.between(next, next + BESIDE_MS));
    const rose = after > before * (1 + SHARE);
    const last = found.at(-1);
    // Several samples see one rise: the one that sees the most of it says what it was.
    if (rose && same && last !== undefined) {
      if (after - before >= last.after - last.before)
        Object.assign(last, { moment, before, after });
    } else if (rose) found.push({ moment, before, after });
    same = rose;
  }
  return found.flatMap((one) => jumpAt(piece, one));
}

/** The jumps of one process, whose samples are in the order of time. */
export const jumpsIn = (samples: readonly MemorySample[]): Jump[] =>
  unbroken(samples).flatMap(jumpsOf);
