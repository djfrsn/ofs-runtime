/**
 * The tokens and the cost of a benchmark's reviews, added up per review and per configuration.
 */
import { priceOf, resolvePrices } from "../../harness/prices.js";
import { estimateCost } from "../../harness/turn-usage.js";
import type { TurnResult } from "../../model/types.js";
import type { ReviewerConfig } from "./suite.js";

export interface Usage {
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
  /** True when any part of `costUsd` was worked out from tokens and the price table, not reported. */
  costEstimated: boolean;
}

function addCount(a: number | null, b: number | undefined): number | null {
  return b === undefined ? a : (a ?? 0) + b;
}

const PRICES = resolvePrices();

/**
 * Adds a turn. An adapter that reports tokens and no cost (Codex) gets the cost its tokens have
 * at the built-in price of the model, as a task's turn does (`turn-usage.ts`), marked estimated.
 */
export function addUsage(
  total: Usage,
  turn: TurnResult["usage"],
  config: ReviewerConfig,
): Usage {
  const price =
    turn === undefined || turn.costUsd !== undefined
      ? undefined
      : priceOf(PRICES, config.adapter, config.model);
  const estimate =
    turn !== undefined && price !== undefined
      ? estimateCost(turn, price)
      : undefined;
  return {
    inputTokens: addCount(total.inputTokens, turn?.inputTokens),
    outputTokens: addCount(total.outputTokens, turn?.outputTokens),
    costUsd: addCount(total.costUsd, turn?.costUsd ?? estimate),
    costEstimated: total.costEstimated || estimate !== undefined,
  };
}

/** Adds a review's totals; a count the review does not know (null) leaves the total as it is. */
export function addUsageTotals(total: Usage, more: Usage): Usage {
  return {
    inputTokens: addCount(total.inputTokens, more.inputTokens ?? undefined),
    outputTokens: addCount(total.outputTokens, more.outputTokens ?? undefined),
    costUsd: addCount(total.costUsd, more.costUsd ?? undefined),
    costEstimated: total.costEstimated || more.costEstimated,
  };
}

export const NO_USAGE: Usage = {
  inputTokens: null,
  outputTokens: null,
  costUsd: null,
  costEstimated: false,
};
