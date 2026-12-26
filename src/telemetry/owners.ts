/**
 * Who each moment of a task belongs to (docs/telemetry.md): the deepest span that ran then, which is
 * the one that began last. Every moment has one owner or none, so the parts always add up to the
 * time on the clock, however the spans lie over each other. No store and no event is known here.
 */

export const OWNERS = [
  "agent",
  "factory",
  "runtime",
  "person",
  "waiting",
] as const;
export type Owner = (typeof OWNERS)[number];

/** A time that somebody had, in whole milliseconds since the epoch. */
export interface Owned {
  owner: Owner;
  start: number;
  end: number;
}

/** The time of each owner, and the time of none. */
export interface Shares {
  owners: Record<Owner, number>;
  notRecordedMs: number;
}

/** Whether `a` is deeper than `b`: it began later or, begun together, ended sooner. */
const isDeeper = (a: Owned, b: Owned): boolean =>
  a.start === b.start ? a.end <= b.end : a.start > b.start;

/** Shares the time from `from` to `to` out among those who had it. */
export function sharesOf(
  spans: readonly Owned[],
  from: number,
  to: number,
): Shares {
  const shares: Shares = {
    owners: { agent: 0, factory: 0, runtime: 0, person: 0, waiting: 0 },
    notRecordedMs: 0,
  };
  const inside = spans
    .filter(({ start, end }) => end > start && end > from && start < to)
    .toSorted((a, b) => a.start - b.start);
  const edges = new Set([from, to]);
  for (const { start, end } of inside)
    for (const edge of [start, end])
      if (edge > from && edge < to) edges.add(edge);
  const running = new Set<Owned>();
  let next = 0;
  let at = from;
  for (const edge of [...edges].toSorted((a, b) => a - b).slice(1)) {
    for (; ; next += 1) {
      const span = inside[next];
      if (span === undefined || span.start > at) break;
      running.add(span);
    }
    let deepest: Owned | undefined;
    for (const span of running)
      if (span.end <= at) running.delete(span);
      else if (deepest === undefined || isDeeper(span, deepest)) deepest = span;
    if (deepest === undefined) shares.notRecordedMs += edge - at;
    else shares.owners[deepest.owner] += edge - at;
    at = edge;
  }
  return shares;
}
