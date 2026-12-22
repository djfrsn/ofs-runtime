/**
 * The cost of a benchmark review: what the adapter reported, or an estimate from its tokens at
 * the built-in price of the model, marked as one.
 */
import { describe, expect, it } from "vitest";
import { priceOf, resolvePrices } from "../../src/harness/prices.js";
import { estimateCost } from "../../src/harness/turn-usage.js";
import {
  addUsage,
  addUsageTotals,
  NO_USAGE,
} from "../../src/review/bench/usage.js";

const sol = { name: "sol", adapter: "codex", model: "gpt-6.2-sol" };
const tokens = { inputTokens: 1_000_000, outputTokens: 100_000 };

describe("a benchmark review's cost", () => {
  it("is the reported cost when the adapter gives one", () => {
    const usage = addUsage(NO_USAGE, { ...tokens, costUsd: 0.5 }, sol);
    expect(usage).toEqual({ ...tokens, costUsd: 0.5, costEstimated: false });
  });

  it("is estimated from the tokens when the adapter reports none, and says so", () => {
    const price = priceOf(resolvePrices(), sol.adapter, sol.model);
    if (price === undefined) throw new Error("gpt-6.2-sol has no price");
    const usage = addUsage(NO_USAGE, tokens, sol);
    expect(usage.costUsd).toBe(estimateCost(tokens, price));
    expect(usage.costUsd).toBeGreaterThan(0);
    expect(usage.costEstimated).toBe(true);
    // A total that holds one estimate is an estimate.
    const reported = addUsage(NO_USAGE, { ...tokens, costUsd: 0.5 }, sol);
    expect(addUsageTotals(reported, usage).costEstimated).toBe(true);
  });

  it("stays unknown for a model without a price, and for a turn without usage", () => {
    const unknown = { ...sol, model: "no-such-model" };
    expect(addUsage(NO_USAGE, tokens, unknown).costUsd).toBeNull();
    expect(addUsage(NO_USAGE, tokens, unknown).costEstimated).toBe(false);
    expect(addUsage(NO_USAGE, undefined, sol)).toEqual(NO_USAGE);
  });
});
