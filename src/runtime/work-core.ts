/**
 * The work pool's decisions with nothing of SQLite, a process or a clock in them: which rows are
 * still there, what one look of a waiter gives it, and what a command is charged. `work-pool.ts`
 * reads the rows, calls these, and writes what they say; the model check
 * (`test/runtime/work-model.test.ts`) drives the same functions through every order of events.
 */
import type { Weight } from "../exec/work.js";
import { learnedWidth, type Sample } from "./work-history.js";
import { grantFor, inUse, type Entry } from "./work-rule.js";

/** A row of the pool: an entry, and what says its process is still there. */
export interface PoolRow extends Entry {
  pid: number;
  heartbeatAt: number;
}

/** What a look goes by. */
export interface PoolRule {
  /** The pool's size now. */
  size: number;
  now: number;
  /** How long a waiter may be passed by later ones that fit. */
  passMs: number;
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
  return { ...out, missing: false, units: grantFor(id, live, rule) };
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
