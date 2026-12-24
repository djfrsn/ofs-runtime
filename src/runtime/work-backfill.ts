/**
 * Which waiter may go before one that is past the pass limit (D-backfill-1): one that is expected
 * to have ended before the other could start anyway. Pure, as `work-rule.ts` is, which walks the
 * waiters and asks here.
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

/** A waiter past the pass limit that is short of units, and what may still go before it. */
export interface Bar {
  /** Its row. */
  id: string;
  /** When it is expected to have its units. */
  startsAt: number;
  /** What goes before it must be expected to have ended earlier than this. */
  until: number;
}

/** The bar a waiter sets that is short of units; undefined when nothing may go before it. */
export function barOf(
  waiter: { id: string; units: number; enqueuedAt: number },
  pool: { free: number; taken: readonly Taken[]; now: number },
  backfillMs = BACKFILL_MS,
): Bar | undefined {
  const startsAt = startOf(waiter.units, pool);
  if (startsAt === undefined) return undefined;
  const until = Math.min(startsAt, waiter.enqueuedAt + backfillMs);
  return until > pool.now ? { id: waiter.id, startsAt, until } : undefined;
}

/** Why a command went before a waiter past the pass limit. */
export interface Passed {
  /** The row of that waiter. */
  id: string;
  /** The longest of the command's earlier runs. */
  longestMs: number;
  /** In how long the waiter was expected to have its units. */
  startsInMs: number;
}

/** Why a command with these earlier runs may go before `bar`; undefined when it may not. */
export function passing(
  bar: Bar,
  walls: readonly number[] | undefined,
  now: number,
): Passed | undefined {
  const longestMs = longestRun(walls ?? []);
  return longestMs !== undefined && now + longestMs < bar.until
    ? { id: bar.id, longestMs, startsInMs: bar.startsAt - now }
    : undefined;
}
