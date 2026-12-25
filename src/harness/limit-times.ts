/**
 * The time at which an agent says its limit resets, read from its sentence: `resets Dec 24 at 11am
 * (America/Los_Angeles)`, `resets 3:30pm (Europe/Berlin)`, `try again at Dec 24th, 2026 11:00 AM`,
 * `try again in 2 hours 5 minutes`, `Resets in 124h22m23s`. For an agent that does not give the time in its protocol.
 */

const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

const AT =
  /\b(?:resets|try again at)(?: at)? (?:([a-z]{3})[a-z]* (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?(?:,| at)? )?(\d{1,2})(?::(\d{2}))? ?(am|pm)\b(?: \(([\w+/-]+)\))?/i;

const IN = /\btry again in ((?:\d+ (?:day|hour|minute|second)s?(?:,? )?)+)/i;

/** `Resets in 124h22m23s`, as Antigravity writes it. */
const IN_SHORT = /\bresets in ((?:\d+[dhms])+)\b/i;

/** By the first letter of the unit. */
const UNIT_MS = new Map([
  ["d", 86_400_000],
  ["h", 3_600_000],
  ["m", 60_000],
  ["s", 1000],
]);

/** A time as a clock on the wall of a zone shows it; `month` from 0. */
interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const asUtc = (t: WallTime): number =>
  Date.UTC(t.year, t.month, t.day, t.hour, t.minute);

/** How far the zone's clock is ahead of UTC at `at`, in ms. */
function offsetAt(format: Intl.DateTimeFormat, at: number): number {
  const wall = wallAt(format, at);
  return asUtc(wall) - Math.floor(at / 60_000) * 60_000;
}

function wallAt(format: Intl.DateTimeFormat, at: number): WallTime {
  const parts = new Map(
    format.formatToParts(at).map(({ type, value }) => [type, Number(value)]),
  );
  return {
    year: parts.get("year") ?? 0,
    month: (parts.get("month") ?? 1) - 1,
    day: parts.get("day") ?? 1,
    hour: parts.get("hour") ?? 0,
    minute: parts.get("minute") ?? 0,
  };
}

/** The clock of a zone, or of this machine without one; undefined for a zone nobody knows. */
function clockOf(zone: string | undefined): Intl.DateTimeFormat | undefined {
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
  } catch {
    return undefined;
  }
}

/** The moment at which the zone's clock shows `wall`. */
function momentOf(format: Intl.DateTimeFormat, wall: WallTime): number {
  const utc = asUtc(wall);
  const near = utc - offsetAt(format, utc);
  // Once more: the first offset may be of the other side of a change to or from summer time.
  return utc - offsetAt(format, near);
}

/** An agent that still refuses names the time that has just passed, and not that of the next day. */
const JUST_PASSED_MS = 3_600_000;

/** The next such time, or the one of the last hour, for a time that names no day. */
function nextOf(
  format: Intl.DateTimeFormat,
  wall: WallTime,
  now: number,
): number {
  const [yesterday, today, tomorrow] = [-1, 0, 1].map((days) =>
    momentOf(format, { ...wall, day: wall.day + days }),
  );
  const recent = [yesterday, today].find(
    (at) => at !== undefined && at > now - JUST_PASSED_MS,
  );
  return recent ?? tomorrow ?? now;
}

/** The one nearest to now, for a date that names no year: a reset is days away, not months. */
function nearestYear(
  format: Intl.DateTimeFormat,
  wall: WallTime,
  now: number,
): number {
  const moments = [wall.year - 1, wall.year, wall.year + 1].map((year) =>
    momentOf(format, { ...wall, year }),
  );
  return moments.reduce((best, moment) =>
    Math.abs(moment - now) < Math.abs(best - now) ? moment : best,
  );
}

function statedAt(said: string, now: number): number | undefined {
  const match = AT.exec(said);
  if (match === null) return undefined;
  const [, monthName, day, year, hour, minute, half, zone] = match;
  const format = clockOf(zone);
  if (format === undefined) return undefined;
  const today = wallAt(format, now);
  const wall: WallTime = {
    ...today,
    hour: (Number(hour) % 12) + (half?.toLowerCase() === "pm" ? 12 : 0),
    minute: Number(minute ?? 0),
  };
  if (monthName === undefined) return nextOf(format, wall, now);
  wall.month = MONTHS.indexOf(monthName.toLowerCase());
  if (wall.month < 0) return undefined;
  wall.day = Number(day);
  if (year === undefined) return nearestYear(format, wall, now);
  return momentOf(format, { ...wall, year: Number(year) });
}

function statedIn(said: string, now: number): number | undefined {
  const span = (IN.exec(said) ?? IN_SHORT.exec(said))?.[1];
  if (span === undefined) return undefined;
  let ms = 0;
  for (const [, count, unit] of span.matchAll(/(\d+) ?([dhms])/gi))
    ms += Number(count) * (UNIT_MS.get((unit ?? "").toLowerCase()) ?? 0);
  return now + ms;
}

/** The moment the sentence names, in clock ms; undefined when it names none this can read. */
export function statedReset(said: string, now: number): number | undefined {
  return statedAt(said, now) ?? statedIn(said, now);
}
