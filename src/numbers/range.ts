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

/**
 * Start of the calendar day containing `now`, in a zone `offsetMinutes` east of UTC (UTC+2 is
 * 120; `Date#getTimezoneOffset()` is the negative of this).
 */
export function startOfDay(now: number, offsetMinutes = 0): number {
  const shift = offsetMinutes * 60_000;
  return Math.floor((now + shift) / DAY) * DAY - shift;
}

/** `today` (since local midnight) and `week` (the last 7 calendar days, today included), both ending at `now` (inclusive). */
export function standardRanges(now: number, offsetMinutes = 0): { today: TimeRange; week: TimeRange } {
  const midnight = startOfDay(now, offsetMinutes);
  return { today: { from: midnight, to: now + 1 }, week: { from: midnight - 6 * DAY, to: now + 1 } };
}
