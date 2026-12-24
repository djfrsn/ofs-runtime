/**
 * Who goes next in the work pool (D-work-turns-1). Pure: every process that waits computes the
 * same answer from the same rows.
 *
 * Waiters are served in the order of their party's (a task's, or a shell command's) last grant,
 * the one longest ago first, then by arrival. A later waiter may pass one that does not fit yet,
 * or one whose task was granted more recently, until that one has waited `passMs`; from then on
 * it is served strictly by arrival and nothing passes it.
 *
 * The waiters of an urgent party go before all others, by that same order among themselves, and
 * no other one passes them while they are short of units. Only a waiter that has waited
 * `urgentPassMs` goes before them, by arrival (D-goes-first-4).
 */
import type { Weight } from "../exec/work.js";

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

/**
 * The units entry `id` may take now, or undefined while it must wait. Walks the waiters in
 * serving order, giving each that fits its units: one that does not fit is passed by those
 * after it, unless it has waited `passMs`, when everything after it waits too. One of an urgent
 * party is passed by urgent ones only, so the units that come free add up for it.
 */
export function grantFor(
  id: string,
  entries: readonly Entry[],
  rule: OrderRule & { size: number },
): number | undefined {
  // A holder that asked for the whole pool has all of it, also when the pool grew under it.
  const whole = entries.some(
    (entry) => entry.granted !== undefined && entry.weight === "all",
  );
  let free = whole ? 0 : rule.size - inUse(entries);
  const urgent = (e: Entry): boolean => rule.urgent?.has(e.party) === true;
  let urgentShort = false;
  for (const waiter of serveOrder(entries, rule)) {
    if (urgentShort && !urgent(waiter)) return undefined;
    const units = unitsOf(waiter.weight, rule.size);
    if (units <= free) {
      if (waiter.id === id) return units;
      free -= units;
      continue;
    }
    if (waiter.id === id) return undefined;
    if (rule.now - waiter.enqueuedAt >= rule.passMs) return undefined;
    urgentShort ||= urgent(waiter);
  }
  return undefined;
}
