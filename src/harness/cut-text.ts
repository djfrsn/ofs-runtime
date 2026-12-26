/**
 * How a large text is cut before it is kept: its beginning, its end and the parts of the middle
 * that report an error, with a note at each place where something was left out.
 */

/** A text up to this many bytes is kept whole. */
const WHOLE = 500_000;
/** What is kept of a larger one at each end, and at most of the errors between. */
const END = 100_000;
const ERRORS = 100_000;
/** What is kept around a line that reports an error, in characters. */
const BEFORE = 500;
const AFTER = 2000;

/** A line that begins with the report of an error, and one that only speaks of it. */
const REPORTS =
  /^[^\S\n]*(?:\S+[^\S\n]+){0,3}?(?:\w*(?:error|exception)\b[^\n]{0,40}[:[(]|fatal\b|panic\b|traceback\b|FAIL(?:ED|URE)?\b|not ok\b|[✖✗×][^\S\n])/gim;
const MENTIONS = /\b(?:error|exception|fail(?:ed|ure)?)\b/gi;

export interface CutText {
  content: Buffer;
  /** How many bytes were left out; absent for a text that is whole. */
  left?: number;
}

interface Span {
  from: number;
  to: number;
}

const isInside = (byte: number | undefined) =>
  byte !== undefined && (byte & 0xc0) === 0x80;

/** `at`, or the next place where a character begins. */
function boundary(bytes: Buffer, at: number): number {
  let place = at;
  while (isInside(bytes[place])) place += 1;
  return place;
}

/** The parts of `text` around its errors, up to `ERRORS` bytes: reports first, then mentions. */
function errorSpans(text: string): Span[] {
  const spans: Span[] = [];
  let room = ERRORS;
  for (const form of [REPORTS, MENTIONS]) {
    let covered = 0;
    for (const { index } of text.matchAll(form)) {
      if (index < covered) continue;
      const span = {
        from: Math.max(covered, index - BEFORE),
        to: Math.min(text.length, index + AFTER),
      };
      covered = span.to;
      if (spans.some((one) => index >= one.from && index < one.to)) continue;
      const size = Buffer.byteLength(text.slice(span.from, span.to));
      if (size > room) return spans;
      room -= size;
      spans.push(span);
    }
  }
  return spans;
}

/** The spans in order, those that touch as one. */
function joined(spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const span of spans.toSorted((a, b) => a.from - b.from)) {
    const last = out.at(-1);
    if (last !== undefined && span.from <= last.to)
      last.to = Math.max(last.to, span.to);
    else out.push({ ...span });
  }
  return out;
}

export function cutText(text: string): CutText {
  const bytes = Buffer.from(text, "utf8");
  if (bytes.length <= WHOLE) return { content: bytes };
  const headEnd = boundary(bytes, END);
  const tailStart = boundary(bytes, bytes.length - END);
  const middle = bytes.toString("utf8", headEnd, tailStart);
  const parts: string[] = [];
  let left = 0;
  let at = 0;
  const leaveOut = (to: number) => {
    const size = Buffer.byteLength(middle.slice(at, to));
    if (size > 0) parts.push(`\n[... ${size} bytes left out ...]\n`);
    left += size;
  };
  for (const { from, to } of joined(errorSpans(middle))) {
    leaveOut(from);
    parts.push(middle.slice(from, to));
    at = to;
  }
  leaveOut(middle.length);
  return {
    content: Buffer.concat([
      bytes.subarray(0, headEnd),
      Buffer.from(parts.join(""), "utf8"),
      bytes.subarray(tailStart),
    ]),
    left,
  };
}
