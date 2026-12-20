/**
 * What a turn cost, in the words every reader of the log uses: **reported** (the adapter said
 * so), **estimated** (the runtime worked it out from the turn's tokens and a price,
 * `src/harness/prices.ts`) or **not reported** (neither, which is never read as zero).
 *
 * One vocabulary for `ofs log`, `ofs show` and the MCP record, so the same turn is never
 * "$0.01" in one place and "not reported" in another. An estimate always carries the `~` and the
 * word *estimated*: it can never be read as a figure an adapter reported.
 */
import type { OfsEvent, Usage } from "./events.js";

/** A cost in USD, as the readers print it: four decimals, which per-turn costs need. */
function usdText(usd: number): string {
  return `$${usd.toFixed(4)}`;
}

/** What one turn's cost is, in words. A turn with no usage at all reported none either. */
export function turnCostText(usage: Usage | undefined): string {
  if (usage?.costUsd !== undefined) return usdText(usage.costUsd);
  if (usage?.estimatedCostUsd !== undefined)
    return `~${usdText(usage.estimatedCostUsd)} estimated`;
  return "cost not reported";
}

/** What a turn cost, at the end of its line in `ofs log`; empty for any other event. */
export function turnCostSuffix(event: OfsEvent): string {
  return event.type === "turn.completed"
    ? ` · ${turnCostText(event.payload.usage)}`
    : "";
}

/**
 * What a set of agent turns cost. The reported sum and the estimated sum are kept apart: adding
 * them would make one number out of two kinds of figure (decision 362).
 */
export interface TurnCostTotals {
  /** Agent turns counted. */
  turns: number;
  /** Sum of the cost the adapters reported, in USD; absent when none reported one. */
  reportedUsd?: number;
  /** Sum of the cost the runtime estimated, in USD; absent when none was estimated. */
  estimatedUsd?: number;
  /** Turns that reported a cost. */
  reported: number;
  /** Turns with an estimated cost. */
  estimated: number;
  /** Turns with neither: not reported. */
  notReported: number;
}

const round = (usd: number) => Math.round(usd * 1e6) / 1e6;

/** Totals over the `usage` of each agent turn, in the order they were run. */
export function sumTurnCosts(
  usages: readonly (Usage | undefined)[],
): TurnCostTotals {
  const totals: TurnCostTotals = {
    turns: usages.length,
    reported: 0,
    estimated: 0,
    notReported: 0,
  };
  let reportedUsd = 0;
  let estimatedUsd = 0;
  for (const usage of usages) {
    if (usage?.costUsd !== undefined) {
      reportedUsd += usage.costUsd;
      totals.reported += 1;
    } else if (usage?.estimatedCostUsd !== undefined) {
      estimatedUsd += usage.estimatedCostUsd;
      totals.estimated += 1;
    } else {
      totals.notReported += 1;
    }
  }
  if (totals.reported > 0) totals.reportedUsd = round(reportedUsd);
  if (totals.estimated > 0) totals.estimatedUsd = round(estimatedUsd);
  return totals;
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/**
 * The totals in one sentence: what was reported, what was estimated and how many turns reported
 * neither. A set of turns that reported nothing at all is "not reported", never "$0.0000".
 */
export function costTotalsText(totals: TurnCostTotals): string {
  const parts: string[] = [];
  if (totals.reportedUsd !== undefined)
    parts.push(`${usdText(totals.reportedUsd)} reported`);
  if (totals.estimatedUsd !== undefined)
    parts.push(
      `~${usdText(totals.estimatedUsd)} estimated over ${plural(totals.estimated, "turn")}`,
    );
  if (parts.length === 0)
    return `not reported (${plural(totals.turns, "turn")})`;
  if (totals.notReported > 0)
    parts.push(`${plural(totals.notReported, "turn")} reported no cost`);
  return parts.join("; ");
}
