/**
 * The work pool's decisions with nothing of SQLite, a process or a clock in them: which rows are
 * still there, what one look of a waiter gives it, and what a command is charged. `work-pool.ts`
 * reads the rows, calls these, and writes what they say; the model check
 * (`test/runtime/work-model.test.ts`) drives the same functions through every order of events.
 */
import type { Weight } from "../exec/work.js";
import type { Passed } from "./work-backfill.js";
import { learnedWidth, type Sample } from "./work-history.js";
import {
  grantOf,
  inUse,
  serveOrder,
  unitsOf,
  type Entry,
  type GrantRule,
  type OrderRule,
} from "./work-rule.js";

/** A row of the pool: an entry, and what says its process is still there. */
export interface PoolRow extends Entry {
  pid: number;
  heartbeatAt: number;
}

/** What a look goes by. */
export interface PoolRule extends GrantRule {
  /** A row whose heartbeat is older than this is stale. */
  staleMs: number;
  alive: (pid: number) => boolean;
}

/** The rows a look keeps and those it removes. */
export interface Reaped<Row> {
  live: Row[];
  gone: Row[];
}

/**
 * The rows that are still there and those to remove: a row of a process that is gone or silent
 * is stale. The row of the one that looks (`self`) is never stale to itself: a machine that
 * slept wakes with every heartbeat old.
 */
export function reap<Row extends Pick<PoolRow, "id" | "pid" | "heartbeatAt">>(
  rows: readonly Row[],
  self: string | undefined,
  rule: Pick<PoolRule, "now" | "staleMs" | "alive">,
): Reaped<Row> {
  const live: Row[] = [];
  const gone: Row[] = [];
  for (const row of rows) {
    const stale =
      row.id !== self &&
      (!rule.alive(row.pid) || row.heartbeatAt < rule.now - rule.staleMs);
    (stale ? gone : live).push(row);
  }
  return { live, gone };
}

/** What one look of `id` finds. */
export interface Look {
  /** The ids of the stale rows, to remove. */
  gone: string[];
  /** Its own row is not there (another process took it for stale): it must wait anew. */
  missing: boolean;
  /** The units it may take now, or holds already; undefined while it must wait. */
  units: number | undefined;
  /** The units the others hold. */
  used: number;
  /** The waiter past the pass limit it goes before, and why, when it may go and there is one. */
  passed?: Passed;
}

/**
 * One look of `id`: the stale rows go, and it takes its units when the rule says it may. A look
 * of one that holds units already gives the same units again and changes nothing.
 */
export function lookAt(
  rows: readonly PoolRow[],
  id: string,
  rule: PoolRule,
): Look {
  const { live, gone } = reap(rows, id, rule);
  const out = { gone: gone.map((row) => row.id), used: inUse(live) };
  const mine = live.find((row) => row.id === id);
  if (mine === undefined) return { ...out, missing: true, units: undefined };
  if (mine.granted !== undefined)
    return {
      ...out,
      missing: false,
      units: mine.granted,
      used: out.used - mine.granted,
    };
  const grant = grantOf(id, live, rule);
  const look: Look = { ...out, missing: false, units: grant?.units };
  if (grant?.passed !== undefined) look.passed = grant.passed;
  return look;
}

/** A row as a reader has it: a holder's with what its grant found. */
export interface SeenRow extends Entry {
  /** The pool's size when it was granted. */
  size?: number | undefined;
  /** The units the others held when it was granted. */
  others?: number | undefined;
}

/**
 * For each waiter that waits for its turn, by its id, the command of another party that asked
 * later and goes first: one that still waits and fits whenever this one does, or is urgent, else
 * one that holds units it was granted when there was room for either of the two and not for both.
 * A waiter that was passed only because it did not fit is not here.
 */
export function turnsBehind<Row extends SeenRow>(
  rows: readonly Row[],
  rule: OrderRule & { size: number },
): Map<string, Row> {
  const out = new Map<string, Row>();
  const order = serveOrder(rows, rule);
  order.forEach((row, at) => {
    const later = (other: Row): boolean =>
      other.party !== row.party && other.seq > row.seq;
    // An urgent one is not passed while it is short of units, however wide it is.
    const noWider = (other: Row): boolean =>
      (rule.urgent?.has(other.party) === true && !rule.urgent.has(row.party)) ||
      unitsOf(other.weight, rule.size) <= unitsOf(row.weight, rule.size);
    const tookRoom = ({ granted, size, others }: Row): boolean => {
      if (granted === undefined || size === undefined || others === undefined)
        return false;
      const withThis = others + unitsOf(row.weight, size);
      return withThis <= size && withThis + granted > size;
    };
    const first =
      order.slice(0, at).find((other) => later(other) && noWider(other)) ??
      rows.find((other) => later(other) && tookRoom(other));
    if (first !== undefined) out.set(row.id, first);
  });
  return out;
}

/**
 * The weight a command is charged: what its runs measured, once they are trusted, and never
 * less than was declared. A measured width is a mean over the run, and a declaration may know
 * the command's widest moment (a suite after an install), so the measurement only adds. `all`
 * and `0` are statements about the command and are never changed.
 */
export function chargedWeight(
  declared: Weight,
  runs: readonly Sample[],
  weights: "learn" | "declared",
): Weight {
  if (declared === "all" || declared === 0 || weights !== "learn")
    return declared;
  const learned = learnedWidth(runs);
  return learned === undefined ? declared : Math.max(learned, declared);
}
