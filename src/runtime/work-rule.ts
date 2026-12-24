/**
 * Who goes next in the work pool (D-work-pool-3). Pure: every process that waits computes the
 * same answer from the same rows.
 *
 * Waiters are served in the order of what their party (a task, or a shell) holds now, fewest
 * units first, then arrival. A later waiter may pass one that does not fit yet, until that one
 * has waited `passMs`; from then on it is served strictly by arrival and nothing passes it.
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
  granted?: number;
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

/** The waiters in the order they are served. */
function serveOrder(
  entries: readonly Entry[],
  now: number,
  passMs: number,
): Entry[] {
  const held = new Map<string, number>();
  for (const e of entries)
    if (e.granted !== undefined)
      held.set(e.party, (held.get(e.party) ?? 0) + e.granted);
  const aged = (e: Entry): boolean => now - e.enqueuedAt >= passMs;
  return entries
    .filter((e) => e.granted === undefined)
    .toSorted((a, b) => {
      if (aged(a) !== aged(b)) return aged(a) ? -1 : 1;
      if (aged(a)) return a.seq - b.seq;
      return (
        (held.get(a.party) ?? 0) - (held.get(b.party) ?? 0) || a.seq - b.seq
      );
    });
}

/**
 * The units entry `id` may take now, or undefined while it must wait. Walks the waiters in
 * serving order, giving each that fits its units: one that does not fit is passed by those
 * after it, unless it has waited `passMs`, when everything after it waits too.
 */
export function grantFor(
  id: string,
  entries: readonly Entry[],
  rule: { size: number; now: number; passMs: number },
): number | undefined {
  // A holder that asked for the whole pool has all of it, also when the pool grew under it.
  const whole = entries.some(
    (entry) => entry.granted !== undefined && entry.weight === "all",
  );
  let free = whole ? 0 : rule.size - inUse(entries);
  for (const waiter of serveOrder(entries, rule.now, rule.passMs)) {
    const units = unitsOf(waiter.weight, rule.size);
    if (units <= free) {
      if (waiter.id === id) return units;
      free -= units;
      continue;
    }
    if (waiter.id === id) return undefined;
    if (rule.now - waiter.enqueuedAt >= rule.passMs) return undefined;
  }
  return undefined;
}
