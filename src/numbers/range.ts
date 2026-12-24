/**
 * Time ranges for the numbers. "Today" starts at midnight in the given UTC offset (the control
 * room passes the offset of the machine it runs on); "7 days" is today plus the 6 calendar days
 * before it. A range is half-open: `from <= t < to`.
 */
export interface TimeRange {
  /** Inclusive start, ms. */
  from: number;
  /** Exclusive end, ms. */
  to: number;
}

const DAY = 86_400_000;

export function inRange(t: number, range: TimeRange): boolean {
  return t >= range.from && t < range.to;
}

/** The UTC day a time is in, as a count of days. */
export const dayOf = (t: number): number => Math.floor(t / DAY);

/** When such a day starts, in ms. */
export const startOf = (day: number): number => day * DAY;

/** The name of such a day: `2026-03-01`. */
export const dayName = (day: number): string =>
  new Date(startOf(day)).toISOString().slice(0, 10);

/**
 * The first and the last UTC day a range touches. One without a start of its own (all time, from
 * the epoch) starts on the first of `days`, those something happened on; undefined when there is none.
 */
export function daySpan(
  range: TimeRange | undefined,
  days: Iterable<number>,
): { first: number; last: number } | undefined {
  const sorted = [...days].toSorted((a, b) => a - b);
  const first =
    range !== undefined && range.from > 0 ? dayOf(range.from) : sorted[0];
  const last = range === undefined ? sorted.at(-1) : dayOf(range.to - 1);
  return first === undefined || last === undefined
    ? undefined
    : { first, last };
}

/**
 * Start of the calendar day containing `now`, in a zone `offsetMinutes` east of UTC (UTC+2 is
 * 120; `Date#getTimezoneOffset()` is the negative of this).
 */
export function startOfDay(now: number, offsetMinutes = 0): number {
  const shift = offsetMinutes * 60_000;
  return Math.floor((now + shift) / DAY) * DAY - shift;
}

/** The two ranges of the overview. */
interface StandardRanges {
  today: TimeRange;
  week: TimeRange;
}

/** `today` (since local midnight) and `week` (the last 7 calendar days, today included), both ending at `now` (inclusive). */
export function standardRanges(now: number, offsetMinutes = 0): StandardRanges {
  const midnight = startOfDay(now, offsetMinutes);
  return {
    today: { from: midnight, to: now + 1 },
    week: { from: midnight - 6 * DAY, to: now + 1 },
  };
}

/** The time ranges a reader may ask for, in the order they are offered. */
export const RANGE_KINDS = ["today", "7d", "30d", "90d", "all"] as const;
export type RangeKind = (typeof RANGE_KINDS)[number];

/** What each range is called. */
export const RANGE_LABEL = {
  today: "Today",
  "7d": "7 days",
  "30d": "30 days",
  "90d": "90 days",
  all: "All",
} satisfies Record<RangeKind, string>;

/** How many calendar days each range covers, today included (`all` covers everything). */
const RANGE_DAYS = {
  today: 1,
  "7d": 7,
  "30d": 30,
  "90d": 90,
  all: undefined,
} satisfies Record<RangeKind, number | undefined>;

export function isRangeKind(value: string): value is RangeKind {
  return RANGE_KINDS.some((kind) => kind === value);
}

/**
 * One of the offered ranges, ending at `now` (inclusive). `today` starts at local midnight, `7d`,
 * `30d` and `90d` that many calendar days back (today counted as one of them), and `all` at the epoch,
 * which is before any event a log can hold.
 */
export function rangeOf(
  kind: RangeKind,
  now: number,
  offsetMinutes = 0,
): TimeRange {
  const days = RANGE_DAYS[kind];
  if (days === undefined) return { from: 0, to: now + 1 };
  return {
    from: startOfDay(now, offsetMinutes) - (days - 1) * DAY,
    to: now + 1,
  };
}

/**
 * The period a range is compared with: as many whole calendar days, ending where the range starts.
 * For `today` that is yesterday, for `90d` the 90 days before it. `all` has nothing before it.
 */
export function previousRangeOf(
  kind: RangeKind,
  now: number,
  offsetMinutes = 0,
): TimeRange | undefined {
  const days = RANGE_DAYS[kind];
  if (days === undefined) return undefined;
  const { from } = rangeOf(kind, now, offsetMinutes);
  return { from: from - days * DAY, to: from };
}
