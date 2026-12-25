/**
 * The price table and the usage one turn records: which model a price is found for, what a turn's
 * tokens cost at it, and when a turn gets an estimate at all. Nothing here starts an agent.
 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MODEL_PRICES,
  priceOf,
  pricesSchema,
  resolvePrices,
  type PriceTable,
} from "../../src/harness/prices.js";
import {
  estimateCost,
  turnUsage,
  usageEvent,
  type TurnUsageInput,
} from "../../src/harness/turn-usage.js";

const DEFAULTS = resolvePrices();

/** A turn's input, with the pieces a test does not care about left empty. */
function input(over: Partial<TurnUsageInput> = {}): TurnUsageInput {
  return {
    reported: undefined,
    costUsd: undefined,
    previousCostUsd: undefined,
    model: undefined,
    adapter: "codex",
    prices: DEFAULTS,
    ...over,
  };
}

/** An ACP usage as `codex` reports one: tokens with a cached split and no cost. */
const TOKENS = {
  inputTokens: 1000,
  outputTokens: 20,
  cachedReadTokens: 800,
  cachedWriteTokens: 100,
  totalTokens: 1920,
};

describe("the price table", () => {
  it("prices only the models whose provider publishes a price", () => {
    // Taken from the provider pages named at the head of prices.ts, read 2026-12-19,
    // 2026-12-20 and 2026-12-25.
    expect(DEFAULT_MODEL_PRICES["claude-haiku-4-5"]).toEqual({
      input: 1,
      cachedInput: 0.1,
      cacheWrite: 1.25,
      output: 5,
    });
    expect(DEFAULT_MODEL_PRICES["gpt-5.6-luna"]).toEqual({
      input: 0.2,
      cachedInput: 0.02,
      cacheWrite: 0.25,
      output: 1.2,
    });
    expect(DEFAULT_MODEL_PRICES["gemini-4-carbon"]).toEqual({
      input: 4,
      cachedInput: 0.2,
      output: 20,
    });
    // Antigravity offers these too, and Google's page has no price of them.
    for (const model of [
      "gemini-pro-orchestrator",
      "gemini-pro-orchestrator-neon",
    ])
      expect(priceOf(DEFAULTS, "antigravity", model)).toBeUndefined();
    // The reviewer model of this repository's own factory has a default.
    expect(priceOf(DEFAULTS, "codex", "gpt-6.2-sol")?.output).toBe(10);
    // Named in docs/benchmarks.md, not on the OpenAI price page: no default, no estimate.
    expect(Object.keys(DEFAULT_MODEL_PRICES)).not.toContain("gpt-6.3-sol");
    expect(priceOf(DEFAULTS, "codex", "gpt-6.3-sol")).toBeUndefined();
    // Claude Code's short names are not model ids on Anthropic's page either.
    for (const short of ["opus", "sonnet", "haiku"])
      expect(priceOf(DEFAULTS, "claude-code", short)).toBeUndefined();
  });

  it("takes a cache write at the input price when the provider publishes none", () => {
    const table = resolvePrices(
      pricesSchema.parse({
        models: { "some-model": { input: 0.3, cachedInput: 0.03, output: 2 } },
      }),
    );
    expect(priceOf(table, "codex", "some-model")?.cacheWrite).toBe(0.3);
    const luna = priceOf(DEFAULTS, "codex", "gpt-5.6-luna");
    expect(luna?.cacheWrite).toBe(0.25);
    expect(luna?.source).toBe("default");
    expect(
      priceOf(DEFAULTS, "claude-code", "claude-haiku-4-5")?.cacheWrite,
    ).toBe(1.25);
  });

  it("matches a model id exactly, without a provider prefix and without a trailing date", () => {
    expect(priceOf(DEFAULTS, "codex", "gpt-6.1-sol")?.model).toBe(
      "gpt-6.1-sol",
    );
    expect(priceOf(DEFAULTS, "opencode", "openai/gpt-5.6-luna")?.model).toBe(
      "gpt-5.6-luna",
    );
    expect(
      priceOf(DEFAULTS, "claude-code", "claude-haiku-4-5-20251001")?.model,
    ).toBe("claude-haiku-4-5");
    expect(
      priceOf(DEFAULTS, "opencode", "anthropic/claude-haiku-4-5-20251001")
        ?.model,
    ).toBe("claude-haiku-4-5");
    // Nothing is guessed from a prefix or a family name.
    expect(priceOf(DEFAULTS, "codex", "gpt-6.1-sol-mini")).toBeUndefined();
    expect(priceOf(DEFAULTS, "claude-code", "claude-haiku")).toBeUndefined();
    expect(priceOf(DEFAULTS, "codex", undefined)).toBeUndefined();
    expect(priceOf(DEFAULTS, "codex", "")).toBeUndefined();
  });

  it("lets the machine config override a default and name an adapter's own short name", () => {
    const config = pricesSchema.parse({
      models: {
        "claude-haiku-4-5": {
          input: 2,
          cachedInput: 0.2,
          cacheWrite: 2.5,
          output: 10,
        },
      },
      aliases: { "claude-code": { haiku: "claude-haiku-4-5" } },
    });
    const table = resolvePrices(config);
    const haiku = priceOf(table, "claude-code", "haiku");
    expect(haiku).toEqual({
      model: "claude-haiku-4-5",
      source: "config",
      input: 2,
      cachedInput: 0.2,
      cacheWrite: 2.5,
      output: 10,
    });
    // The alias belongs to one adapter; another adapter's turns are not affected by it.
    expect(priceOf(table, "codex", "haiku")).toBeUndefined();
    // A model the config says nothing about keeps its default.
    expect(priceOf(table, "codex", "gpt-6.1-sol")?.source).toBe("default");
  });

  it("refuses a price that is not a price", () => {
    expect(
      pricesSchema.safeParse({
        models: { m: { input: -1, cachedInput: 0, output: 1 } },
      }).success,
    ).toBe(false);
    expect(
      pricesSchema.safeParse({ models: { m: { input: 1, output: 1 } } })
        .success,
    ).toBe(false);
    expect(pricesSchema.safeParse({ unknown: 1 }).success).toBe(false);
  });
});

describe("what a turn's usage records", () => {
  it("keeps a reported cost as reported and never estimates over it", () => {
    const usage = turnUsage(
      input({ reported: TOKENS, costUsd: 0.5, model: "gpt-5.6-luna" }),
    );
    expect(usage).toEqual({
      inputTokens: 1900,
      outputTokens: 20,
      cachedReadTokens: 800,
      cachedWriteTokens: 100,
      costUsd: 0.5,
      sessionCostUsd: 0.5,
    });
    expect(usage?.estimatedCostUsd).toBeUndefined();
  });

  it("reports a cumulative cost as this turn's share of it", () => {
    const usage = turnUsage(
      input({ reported: TOKENS, costUsd: 0.0319, previousCostUsd: 0.0185 }),
    );
    expect(usage?.costUsd).toBeCloseTo(0.0134, 6);
    // A figure that fell (a new session on the same key) is taken whole, not as a negative.
    expect(
      turnUsage(input({ costUsd: 0.01, previousCostUsd: 0.5 }))?.costUsd,
    ).toBe(0.01);
  });

  it("estimates a turn with tokens and a price, pricing the cached split apart", () => {
    const usage = turnUsage(input({ reported: TOKENS, model: "gpt-5.6-luna" }));
    // 1000 fresh input at $0.20, 800 cached reads at $0.02, 100 cache writes at $0.25
    // and 20 output at $1.20, all per million tokens.
    const expected = (1000 * 0.2 + 800 * 0.02 + 100 * 0.25 + 20 * 1.2) / 1e6;
    expect(usage?.estimatedCostUsd).toBe(expected);
    expect(usage?.estimatedCostUsd).toBe(0.000265);
    expect(usage?.costUsd).toBeUndefined();
    expect(usage?.estimatePrices).toEqual({
      model: "gpt-5.6-luna",
      source: "default",
      input: 0.2,
      cachedInput: 0.02,
      cacheWrite: 0.25,
      output: 1.2,
    });
    // Pricing every input token as fresh would cost more: the split is what makes it an estimate
    // and not an upper bound.
    expect(usage?.estimatedCostUsd).toBeLessThan((1900 * 0.2 + 20 * 1.2) / 1e6);
  });

  it("estimates a turn of antigravity on a Gemini model, whose output holds the thinking", () => {
    const reported = {
      inputTokens: 15009,
      outputTokens: 258,
      cachedReadTokens: 10410,
      cachedWriteTokens: 0,
      thoughtTokens: 120,
      totalTokens: 25677,
    };
    const on = (model: string) =>
      turnUsage(input({ adapter: "antigravity", reported, model }));
    expect(on("gemini-4-hydrogen")?.estimatedCostUsd).toBeCloseTo(
      (15009 * 1.5 + 10410 * 0.075 + 258 * 7.5) / 1e6,
      9,
    );
    expect(on("gemini-pro-orchestrator")).toEqual({
      inputTokens: 25419,
      outputTokens: 258,
      cachedReadTokens: 10410,
      cachedWriteTokens: 0,
    });
  });

  it("leaves a turn with tokens and no price as not reported", () => {
    const usage = turnUsage(input({ reported: TOKENS, model: "gpt-6.3-sol" }));
    expect(usage).toEqual({
      inputTokens: 1900,
      outputTokens: 20,
      cachedReadTokens: 800,
      cachedWriteTokens: 100,
    });
    // The same turn with no model recorded at all.
    expect(turnUsage(input({ reported: TOKENS }))?.estimatedCostUsd).toBe(
      undefined,
    );
  });

  it("records no usage at all for a turn that reported none", () => {
    expect(turnUsage(input({ model: "gpt-5.6-luna" }))).toBeUndefined();
    expect(turnUsage(input({ reported: null }))).toBeUndefined();
  });

  it("prices a turn whose agent reported no cached split from its totals alone", () => {
    const usage = turnUsage(
      input({
        reported: { inputTokens: 1000, outputTokens: 20, totalTokens: 1020 },
        model: "gpt-5.6-luna",
      }),
    );
    expect(usage?.cachedReadTokens).toBeUndefined();
    expect(usage?.estimatedCostUsd).toBe((1000 * 0.2 + 20 * 1.2) / 1e6);
  });

  it("never prices a negative number of fresh input tokens", () => {
    const price = priceOf(DEFAULTS, "codex", "gpt-5.6-luna");
    expect(price).toBeDefined();
    if (price === undefined) return;
    // An agent whose cached counts are not part of its input total: the fresh part is 0, not -500.
    expect(
      estimateCost(
        { inputTokens: 100, outputTokens: 0, cachedReadTokens: 600 },
        price,
      ),
    ).toBe((600 * 0.02) / 1e6);
  });

  it("carries the estimate into the transcript event, beside the reported figure", () => {
    const estimated = usageEvent(
      "t-1:coder",
      { inputTokens: 1900, outputTokens: 20, estimatedCostUsd: 0.00026 },
      undefined,
    );
    expect(estimated).toEqual({
      type: "usage",
      sessionKey: "t-1:coder",
      inputTokens: 1900,
      outputTokens: 20,
      estimatedCostUsd: 0.00026,
    });
    const reported = usageEvent("t-1:coder", { costUsd: 0.0134 }, 0.0319);
    expect(reported).toEqual({
      type: "usage",
      sessionKey: "t-1:coder",
      reportedCostUsd: 0.0319,
    });
  });
});

describe("an empty `prices` section of the machine config", () => {
  it("leaves the defaults as they are: the config corrects them, it never empties them", () => {
    const table: PriceTable = resolvePrices(
      pricesSchema.parse({ models: {}, aliases: {} }),
    );
    expect(priceOf(table, "codex", "gpt-5.6-luna")?.source).toBe("default");
    expect(Object.keys(table.models).length).toBe(
      Object.keys(DEFAULT_MODEL_PRICES).length,
    );
  });
});
