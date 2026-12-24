/**
 * Who goes next in the work pool (D-work-turns-1). Pure: every process that waits computes the
 * same answer from the same rows.
 *
 * Waiters are served in the order of their party's (a task's, or a shell command's) last grant,
 * the one longest ago first, then by arrival. A later waiter may pass one that does not fit yet,
 * or one whose task was granted more recently, until that one has waited `passMs`; from then on
 * it is served strictly by arrival, and only a command that is expected to have ended before it
 * could start passes it, for a bounded time (`work-backfill.ts`).
 *
 * The waiters of an urgent party go before all others, by that same order among themselves, and
 * no other one passes them while they are short of units. Only a waiter that has waited
 * `urgentPassMs` goes before them, by arrival (D-goes-first-4).
 */
import type { Weight } from "../exec/work.js";
import {
  barOf,
  endOf,
  passing,
  type Bar,
  type Passed,
  type Taken,
} from "./work-backfill.js";

/** One row of the pool: a command that waits or holds units. */
export interface Entry {
  id: string;
  /** Arrival order. */
  seq: number;
  /** Whose command it is, for fairness: a task id, or a name for a shell. */
  party: string;
  weight: Weight;
  /** The units it holds; undefined while it waits. */
  granted?: number | undefined;
  enqueuedAt: number;
  /** When it was given its units; undefined while it waits. */
  grantedAt?: number | undefined;
  /** How long the kept runs of the same command took; undefined when they were not read. */
  walls?: readonly number[] | undefined;
}

/** The units a weight takes of a pool of `size`: at least one, at most all of it. */
export function unitsOf(weight: Weight, size: number): number {
  // A weight that is no number is read as the database reads it (NULL): the whole pool. Left
  // as it was, it would compare false with every free count and its command would wait for ever.
  if (weight === "all" || Number.isNaN(weight)) return size;
  return Math.min(Math.max(1, Math.floor(weight)), size);
}

/** Units in use. */
export function inUse(entries: readonly Entry[]): number {
  return entries.reduce((sum, e) => sum + (e.granted ?? 0), 0);
}

/** What the order goes by. */
export interface OrderRule {
  now: number;
  /** How long a waiter may be passed by later ones. */
  passMs: number;
  /**
   * The parties that were granted units, each once, the one granted longest ago first
   * (`turnTaken`). A party that is not in it was never granted, and goes before all that are.
   */
  turns: readonly string[];
  /** The parties that go first. Default: none. */
  urgent?: ReadonlySet<string>;
  /** How long a waiter may be passed by those of an urgent party. Default `URGENT_PASS_MS`. */
  urgentPassMs?: number;
}

/** What a grant goes by. */
export interface GrantRule extends OrderRule {
  /** The pool's size. */
  size: number;
  /**
   * How long after it asked a waiter past `passMs` may be passed by those expected to have ended
   * before it could start. Default `BACKFILL_MS`.
   */
  backfillMs?: number;
}

/** How long an urgent task may keep another's command waiting, unless a test says otherwise. */
const URGENT_PASS_MS = 30 * 60_000;

/** How many parties' last grants are remembered. */
const KEEP_TURNS = 200;

/**
 * `turns` after a grant to `party`: it is now the last. Past `KEEP_TURNS` the oldest is
 * forgotten, which still puts it before all that are remembered.
 */
export function turnTaken(turns: readonly string[], party: string): string[] {
  return [...turns.filter((other) => other !== party), party].slice(
    -KEEP_TURNS,
  );
}

/** The waiters in the order they are served. */
export function serveOrder<Row extends Entry>(
  entries: readonly Row[],
  { now, passMs, turns, urgent, urgentPassMs = URGENT_PASS_MS }: OrderRule,
): Row[] {
  const last = new Map(turns.map((party, at) => [party, at]));
  const turn = (e: Entry): number => last.get(e.party) ?? -1;
  const aged = (e: Entry): boolean => now - e.enqueuedAt >= passMs;
  /** 0: waited so long that nobody goes before it; 1: urgent; 2: every other. */
  const rank = (e: Entry): number => {
    if (now - e.enqueuedAt >= urgentPassMs) return 0;
    return urgent?.has(e.party) === true ? 1 : 2;
  };
  return entries
    .filter((e) => e.granted === undefined)
    .toSorted((a, b) => {
      if (rank(a) !== rank(b)) return rank(a) - rank(b);
      if (aged(a) !== aged(b)) return aged(a) ? -1 : 1;
      if (aged(a)) return a.seq - b.seq;
      return turn(a) - turn(b) || a.seq - b.seq;
    });
}

/** What a waiter is given. */
export interface Grant {
  units: number;
  /** The waiter past the pass limit it goes before, and why; undefined when there is none. */
  passed: Passed | undefined;
}

/** The units nobody holds. */
function freeNow(entries: readonly Entry[], size: number): number {
  // A holder that asked for the whole pool has all of it, also when the pool grew under it.
  const whole = entries.some(
    (entry) => entry.granted !== undefined && entry.weight === "all",
  );
  return whole ? 0 : size - inUse(entries);
}

/** The units that are held, and when each holder is expected to give them back. */
function heldNow(entries: readonly Entry[], now: number): Taken[] {
  const out: Taken[] = [];
  for (const { granted, grantedAt, walls } of entries) {
    if (granted === undefined) continue;
    const endsAt =
      grantedAt === undefined ? undefined : endOf(walls, now, now - grantedAt);
    out.push({ units: granted, endsAt });
  }
  return out;
}

/** The one of two bars that lets less pass; undefined when `next` lets nothing pass. */
const lowerBar = (
  bar: Bar | undefined,
  next: Bar | undefined,
): Bar | undefined =>
  bar === undefined || next === undefined || next.until < bar.until
    ? next
    : bar;

/**
 * What entry `id` may take now, or undefined while it must wait. Walks the waiters in serving
 * order, giving each that fits its units. One that does not fit is passed by those after it; once
 * it has waited `passMs`, only by those that are expected to have ended before it could start
 * (`barOf`). One of an urgent party is passed by urgent ones only, and by none once it has waited
 * `passMs`, so the units that come free add up for it.
 */
export function grantOf(
  id: string,
  entries: readonly Entry[],
  rule: GrantRule,
): Grant | undefined {
  const { now, size } = rule;
  let free = freeNow(entries, size);
  const taken = heldNow(entries, now);
  const urgent = (e: Entry): boolean => rule.urgent?.has(e.party) === true;
  let urgentShort = false;
  let bar: Bar | undefined;
  for (const waiter of serveOrder(entries, rule)) {
    if (urgentShort && !urgent(waiter)) return undefined;
    const units = unitsOf(waiter.weight, size);
    if (units <= free) {
      const passed = bar && passing(bar, waiter.walls, now);
      const barred = bar !== undefined && passed === undefined;
      if (waiter.id === id) return barred ? undefined : { units, passed };
      if (barred) continue;
      free -= units;
      taken.push({ units, endsAt: endOf(waiter.walls, now) });
      continue;
    }
    if (waiter.id === id) return undefined;
    if (now - waiter.enqueuedAt >= rule.passMs) {
      if (urgent(waiter)) return undefined;
      const pool = { free, taken, now };
      bar = lowerBar(bar, barOf({ ...waiter, units }, pool, rule.backfillMs));
      if (bar === undefined) return undefined;
    }
    urgentShort ||= urgent(waiter);
  }
  return undefined;
}

/** The units entry `id` may take now, or undefined while it must wait (`grantOf`). */
export function grantFor(
  id: string,
  entries: readonly Entry[],
  rule: GrantRule,
): number | undefined {
  return grantOf(id, entries, rule)?.units;
}
