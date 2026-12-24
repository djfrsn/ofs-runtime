/**
 * Which waiter may go before one that is past the pass limit (D-backfill-1): one that is expected
 * to have ended before the other could start anyway, and that takes only units the other can do
 * without should it not have. Pure, as `work-rule.ts` is, which walks the waiters and asks here.
 */
import { leftOfRun, longestRun } from "./work-history.js";

/**
 * How long after it asked a waiter may be passed this way, unless a test says otherwise. What
 * passes it is also expected to have ended by then.
 */
const BACKFILL_MS = 10 * 60_000;

/** Units that come back when their command ends. */
export interface Taken {
  units: number;
  /** When the command is expected to have ended; undefined when its time is not known. */
  endsAt: number | undefined;
}

/** When a command that has run for `ranMs` is expected to end, on the early side. */
export function endOf(
  walls: readonly number[] | undefined,
  now: number,
  ranMs = 0,
): number | undefined {
  const left = leftOfRun(walls ?? [], ranMs);
  return left === undefined ? undefined : now + left;
}

/**
 * When a waiter that needs `units` could start: once the commands that hold units have given back
 * enough, the one expected to end first counted first. One whose time is not known may end at any
 * moment, so it counts as ending now; but when the waiter cannot start without such units nothing
 * is known, and the answer is undefined.
 */
function startOf(
  units: number,
  pool: { free: number; taken: readonly Taken[]; now: number },
): number | undefined {
  const { free, taken, now } = pool;
  const known = taken.filter((one) => one.endsAt !== undefined);
  if (free + known.reduce((sum, one) => sum + one.units, 0) < units)
    return undefined;
  const byEnd = taken
    .map((one) => ({ units: one.units, endsAt: one.endsAt ?? now }))
    .toSorted((a, b) => a.endsAt - b.endsAt);
  let room = free;
  for (const one of byEnd) {
    room += one.units;
    if (room >= units) return one.endsAt;
  }
  return undefined;
}

/**
 * What any set of some commands holds, once one of `units` is added to them: `sums`, and each of
 * them with `units` more. More than the pool's size is left out, as no waiter fits beside it.
 */
export function withUnits(
  sums: ReadonlySet<number>,
  units: number,
  size: number,
): ReadonlySet<number> {
  const out = new Set(sums);
  for (const sum of sums) if (sum + units <= size) out.add(sum + units);
  return out;
}

/** The waiters past the pass limit that cannot go, and what may still go before them. */
export interface Bar {
  /** The row of the one expected to have its units first. */
  id: string;
  /** When that one is expected to have its units. */
  startsAt: number;
  /** What goes before them must be expected to have ended earlier than this. */
  until: number;
  /**
   * The units they can do without in whatever order the commands ahead of them end: what goes
   * before them takes no more, so one that never ended would not make them wait (D-backfill-2).
   */
  spare: number;
}

/** What a waiter that cannot go finds. */
interface Found {
  size: number;
  free: number;
  taken: readonly Taken[];
  /** The units that any set of the commands that hold units or are served before it takes. */
  sums: ReadonlySet<number>;
  now: number;
  /** What the waiters before it have set. */
  bar: Bar | undefined;
}

/** `found.bar` with a waiter that cannot go added; undefined when nothing may go before it. */
export function barOf(
  waiter: { id: string; units: number; enqueuedAt: number },
  found: Found,
  backfillMs = BACKFILL_MS,
): Bar | undefined {
  const { bar, now } = found;
  // It starts once the commands ahead of it hold no more than `beside`. Of the units they may hold
  // then, the most leave the least to spare.
  const beside = found.size - waiter.units;
  const most = Math.max(...[...found.sums].filter((sum) => sum <= beside));
  const spare = Math.min(beside - most, bar?.spare ?? Infinity);
  if (spare < 1) return undefined;
  // One that fits waits only for those before it, and starts no earlier than they do.
  if (bar !== undefined && waiter.units <= found.free) return { ...bar, spare };
  const startsAt = startOf(waiter.units, found);
  if (startsAt === undefined) return undefined;
  const until = Math.min(startsAt, waiter.enqueuedAt + backfillMs);
  if (until <= now) return undefined;
  return bar !== undefined && bar.until <= until
    ? { ...bar, spare }
    : { id: waiter.id, startsAt, until, spare };
}

/** `bar`, once a command of `units` went before it. */
export const lessSpare = (
  bar: Bar | undefined,
  units: number,
): Bar | undefined => bar && { ...bar, spare: bar.spare - units };

/** Why a command went before a waiter past the pass limit. */
export interface Passed {
  /** The row of that waiter. */
  id: string;
  /** The longest of the command's earlier runs. */
  longestMs: number;
  /** In how long the waiter was expected to have its units. */
  startsInMs: number;
}

/** Why a command with these units and earlier runs may go before `bar`; undefined when it may not. */
export function passing(
  bar: Bar | undefined,
  { units, walls }: { units: number; walls: readonly number[] | undefined },
  now: number,
): Passed | undefined {
  const longestMs = longestRun(walls ?? []);
  return bar !== undefined &&
    longestMs !== undefined &&
    units <= bar.spare &&
    now + longestMs < bar.until
    ? { id: bar.id, longestMs, startsInMs: bar.startsAt - now }
    : undefined;
}
