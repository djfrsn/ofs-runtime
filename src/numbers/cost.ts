/**
 * Cost the agents reported, and the cost the runtime estimated for turns whose adapter reported
 * none (docs/events.md). Missing is not zero: a turn with neither a reported nor an estimated cost
 * is counted in `notReported`, never added as 0, and a sum with no reported turn has `usd: null`.
 *
 * The two are never added together here: `usd` is only ever what adapters reported, `estimatedUsd`
 * only ever what the runtime worked out from tokens and a price, so a reader of either always
 * knows which kind of number it has (decision 362).
 */
import type { NumbersEvent } from "./facts.js";
import { fieldsOf, finiteOf, numberOf } from "./payload.js";
import { inRange, type TimeRange } from "./range.js";

export interface CostSum {
  /** Sum of `usage.costUsd` over the turns that reported one; null when none did. */
  usd: number | null;
  /** Turns that reported a cost. */
  reported: number;
  /**
   * Sum of `usage.estimatedCostUsd` over the turns the runtime estimated; null when none was
   * estimated. Never part of `usd`.
   */
  estimatedUsd: number | null;
  /** Turns with an estimated cost. */
  estimated: number;
  /** Turns with neither a reported nor an estimated cost: not reported, never zero. */
  notReported: number;
  /** Tokens, over the turns that reported them; null when none did. */
  inputTokens: number | null;
  outputTokens: number | null;
}

export function emptyCost(): CostSum {
  return {
    usd: null,
    reported: 0,
    estimatedUsd: null,
    estimated: 0,
    notReported: 0,
    inputTokens: null,
    outputTokens: null,
  };
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Adds one turn's `usage` (the payload field; anything else counts as not reported). A reported
 * cost wins over an estimate, which the runtime never writes beside one anyway. Mutates `sum`.
 */
export function addTurnCost(sum: CostSum, usage: unknown): CostSum {
  const u = fieldsOf(usage);
  const costUsd = finiteOf(u["costUsd"]);
  const estimatedUsd = finiteOf(u["estimatedCostUsd"]);
  if (costUsd !== undefined) {
    sum.usd = round((sum.usd ?? 0) + costUsd);
    sum.reported += 1;
  } else if (estimatedUsd !== undefined) {
    sum.estimatedUsd = round((sum.estimatedUsd ?? 0) + estimatedUsd);
    sum.estimated += 1;
  } else {
    sum.notReported += 1;
  }
  const inputTokens = numberOf(u["inputTokens"]);
  if (inputTokens !== undefined)
    sum.inputTokens = (sum.inputTokens ?? 0) + inputTokens;
  const outputTokens = numberOf(u["outputTokens"]);
  if (outputTokens !== undefined)
    sum.outputTokens = (sum.outputTokens ?? 0) + outputTokens;
  return sum;
}

/** Adds `b` into `a` (mutates `a`). */
export function mergeCost(a: CostSum, b: CostSum): CostSum {
  if (b.usd !== null) a.usd = round((a.usd ?? 0) + b.usd);
  a.reported += b.reported;
  if (b.estimatedUsd !== null)
    a.estimatedUsd = round((a.estimatedUsd ?? 0) + b.estimatedUsd);
  a.estimated += b.estimated;
  a.notReported += b.notReported;
  if (b.inputTokens !== null)
    a.inputTokens = (a.inputTokens ?? 0) + b.inputTokens;
  if (b.outputTokens !== null)
    a.outputTokens = (a.outputTokens ?? 0) + b.outputTokens;
  return a;
}

/** One agent turn's time and usage, enough for cost over a time range. */
export interface TurnCost {
  /** Event time in ms. */
  at: number;
  usage: unknown;
}

/** The turn costs of a list of events (`turn.completed` only). */
export function turnCosts(events: readonly NumbersEvent[]): TurnCost[] {
  const out: TurnCost[] = [];
  for (const e of events) {
    if (e.type !== "turn.completed") continue;
    out.push({ at: Date.parse(e.time), usage: fieldsOf(e.payload)["usage"] });
  }
  return out;
}

/** Cost of the turns whose event time falls in `range` (every turn when no range). */
export function costOf(turns: readonly TurnCost[], range?: TimeRange): CostSum {
  const sum = emptyCost();
  for (const t of turns)
    if (range === undefined || inRange(t.at, range)) addTurnCost(sum, t.usage);
  return sum;
}
