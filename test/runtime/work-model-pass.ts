/**
 * What the properties of the model check (`work-model-check.ts`) read off a state: the rows that
 * count, the grants a look would give, and who may go before a waiter past the pass limit. That
 * last is stated here in its own words, not with the functions of the rule it checks
 * (`src/runtime/work-backfill.ts`).
 */
import { reap, type PoolRow } from "../../src/runtime/work-core.js";
import { inUse, unitsOf } from "../../src/runtime/work-rule.js";
import {
  isLate,
  isShut,
  looked,
  poolRows,
  ruleOf,
  type Bounds,
  type State,
} from "./work-model.js";

/** The rows no look would remove, whoever looks. */
export function liveRows(state: State, bounds: Bounds): PoolRow[] {
  return reap(poolRows(state, bounds), undefined, ruleOf(state, bounds)).live;
}

const seen = new WeakMap<State, Map<number, number>>();

/** The waiters a look would serve now, each asked by itself. */
export function enabled(state: State, bounds: Bounds): Map<number, number> {
  const known = seen.get(state);
  if (known !== undefined) return known;
  const out = grantsIn(state, bounds);
  seen.set(state, out);
  return out;
}

export function grantsIn(state: State, bounds: Bounds): Map<number, number> {
  const out = new Map<number, number>();
  state.requesters.forEach((q, r) => {
    if (q.status !== "waiting") return;
    const step = looked(state, bounds, r);
    const told = step.to.requesters[r]?.told;
    if (step.kind === "grant" && told !== undefined) out.set(r, told);
  });
  return out;
}

/** The units a look may give: none beside a holder that asked for the whole pool. */
export function freeOf(state: State, live: readonly PoolRow[]): number {
  const whole = live.some(
    (row) => row.granted !== undefined && row.weight === "all",
  );
  return whole ? 0 : state.size - inUse(live);
}

/** The class of a command that has only just asked (`classOf`). */
export const ownClass = (bounds: Bounds, r: number): number =>
  bounds.requesters[r]?.urgent === true ? 1 : 2;

/**
 * Who goes before whom whatever the turns say: 0, one that waited past the bound on urgent tasks;
 * 1, a command of an urgent task; 2, every other.
 */
export const classOf = (row: PoolRow, bounds: Bounds): number =>
  isLate(row) ? 0 : ownClass(bounds, row.pid);

/** Whether `one` goes before `other` whatever the turns are: by its class, or as it has aged. */
export function goesFirst(
  one: PoolRow,
  other: PoolRow,
  bounds: Bounds,
): boolean {
  const by = classOf(one, bounds) - classOf(other, bounds);
  if (by !== 0 || one.enqueuedAt >= 0) return by < 0;
  return other.enqueuedAt >= 0 || one.seq < other.seq;
}

/** What a waiter past the pass limit finds. */
interface Ahead {
  /** The units that are free for it. */
  free: number;
  /** The holders, and the waiters that go before it and hold units as soon as they look. */
  back: { units: number; left: number | undefined }[];
}

/**
 * How much longer a command is expected to run, on the short side: up to the least of its earlier
 * runs that a quarter of those it has not outlasted took at most; undefined when it has outlasted
 * them all, or there are none.
 */
function leftOf(row: PoolRow): number | undefined {
  const ran = 0 - (row.grantedAt ?? 0);
  const longer = (row.walls ?? []).filter((wall) => wall > ran);
  const quarter = longer.filter(
    (wall) =>
      longer.filter((other) => other <= wall).length * 4 >= longer.length,
  );
  return quarter.length === 0 ? undefined : Math.min(...quarter) - ran;
}

function aheadOf(state: State, bounds: Bounds, waiter: PoolRow): Ahead {
  const live = liveRows(state, bounds);
  const can = enabled(state, bounds);
  const own = classOf(waiter, bounds);
  const out: Ahead = { free: freeOf(state, live), back: [] };
  for (const row of live) {
    const left = leftOf(row);
    if (row.granted !== undefined) {
      out.back.push({ units: row.granted, left });
      continue;
    }
    const units = can.get(row.pid);
    const other = classOf(row, bounds);
    const first =
      other < own ||
      (other === own && row.enqueuedAt < 0 && row.seq < waiter.seq);
    if (units === undefined || !first) continue;
    out.free -= units;
    out.back.push({ units, left });
  }
  return out;
}

/**
 * Whether `light` is expected to have ended before a waiter that needs `need` units could start.
 * Stated by the moment `light` ends at the latest: with everything given back that may have been
 * by then, which is all of a command nobody knows the time of, the waiter still does not fit; and
 * it does fit once all have ended whose time is known.
 */
function endsBefore(light: PoolRow, need: number, ahead: Ahead): boolean {
  if (light.walls === undefined) return false;
  const longest = Math.max(...light.walls);
  const given = (counts: (left: number | undefined) => boolean): number =>
    ahead.back.reduce(
      (sum, one) => sum + (counts(one.left) ? one.units : 0),
      ahead.free,
    );
  return (
    given((left) => left === undefined || left <= longest) < need &&
    given((left) => left !== undefined) >= need
  );
}

/**
 * Whether `heavy` can do without the units of `light` for as long as `light` likes: whichever of the
 * commands that go before either of them are left, when `heavy` fits beside those it fits beside
 * those and `light`.
 */
function sparesUnits(
  state: State,
  bounds: Bounds,
  light: PoolRow,
  heavy: PoolRow,
): boolean {
  const can = enabled(state, bounds);
  const units = (row: PoolRow) => unitsOf(row.weight, state.size);
  let left = new Set([0]);
  for (const row of liveRows(state, bounds)) {
    if (row.pid === light.pid || row.pid === heavy.pid) continue;
    const goes = can.has(row.pid) && goesFirst(row, light, bounds);
    const waits = row.granted === undefined;
    if (waits && !goes && !goesFirst(row, heavy, bounds)) continue;
    const more = row.granted ?? units(row);
    left = new Set([...left].flatMap((sum) => [sum, sum + more]));
  }
  return [...left].every(
    (sum) =>
      sum + units(heavy) > state.size ||
      sum + units(light) + units(heavy) <= state.size,
  );
}

/**
 * Whether `light` may go before `heavy`, a waiter past the pass limit that cannot go: only while
 * `heavy` is of an ordinary task and not past the bound on this, when `light` is expected to have
 * ended before `heavy` could start, and when `heavy` can do without its units should it not have. A
 * `heavy` that fits and cannot go is itself behind such a waiter, and starts no earlier than that
 * one.
 */
export function mayPass(
  state: State,
  bounds: Bounds,
  light: PoolRow,
  heavy: PoolRow,
): boolean {
  if (isShut(heavy) || classOf(heavy, bounds) !== 2) return false;
  if (!sparesUnits(state, bounds, light, heavy)) return false;
  const need = unitsOf(heavy.weight, state.size);
  const ahead = aheadOf(state, bounds, heavy);
  if (need > ahead.free) return endsBefore(light, need, ahead);
  return liveRows(state, bounds).some(
    (row) =>
      row.granted === undefined &&
      row.enqueuedAt < 0 &&
      row.seq < heavy.seq &&
      unitsOf(row.weight, state.size) > aheadOf(state, bounds, row).free &&
      mayPass(state, bounds, light, row),
  );
}
