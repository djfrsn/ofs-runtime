/**
 * What a model's tokens cost, so a turn whose adapter reports tokens but no cost can be given an
 * estimate (`turn-usage.ts`). Prices are in US dollars per million tokens and come from the
 * machine config (`prices`, docs/config.md), which starts from the defaults below.
 *
 * ## Where the defaults come from
 *
 * Each default is the provider's own published price, read from its price page on the date
 * beside it. Nothing here is from memory, and a model whose price is not on its provider's page
 * has no default: it is simply not in the table, and a turn on it stays "not reported".
 *
 * | Provider | Page | Read on |
 * | --- | --- | --- |
 * | Anthropic | https://platform.claude.com/docs/en/about-claude/pricing | 2026-12-19, `claude-haiku-5-5` 2026-12-25 |
 * | OpenAI | https://developers.openai.com/api/docs/pricing | 2026-12-20 |
 * | Google | https://aistudio.google.com/docs/pricing | 2026-12-25 |
 *
 * An entry may leave `cacheWrite` out (a provider that bills a cache write at the ordinary input
 * price): the input price is then used for cache writes.
 *
 * ## How a model id is matched
 *
 * `priceOf` tries, in order: the model as the turn recorded it; the same without a provider
 * prefix (`openai/gpt-5.6-luna` -> `gpt-5.6-luna`); then each of those two without a trailing
 * date (`claude-haiku-4-5-20251001` -> `claude-haiku-4-5`). Each candidate is looked up in
 * the adapter's alias table first (`prices.aliases.<adapter>`) and then in the price table
 * itself. There is no other rule: a model id the table does not name has no price, and nothing
 * is guessed from a prefix or a family name.
 *
 * An **alias** maps a name one adapter reports to a model id in the table. Claude Code resolves
 * `claude-haiku-4-5` to its own short name `haiku` and reports that back (docs/harness.md), and
 * which generation such a short name means depends on the account and changes over time, so the
 * short names get no default: a person maps the ones their account uses.
 */
import { z } from "zod";

/** Dollars per million tokens of one model, as a provider publishes them. */
export interface ModelPrice {
  /** Input tokens that were neither read from nor written to the prompt cache. */
  input: number;
  /** Tokens read from the prompt cache. */
  cachedInput: number;
  /** Tokens written to the prompt cache. The input price when the provider publishes none. */
  cacheWrite?: number | undefined;
  output: number;
}

/** A price ready to use: every figure resolved, with the id and the source it came from. */
export interface PricedModel {
  /** The model id the price is listed under, which need not be the id the turn recorded. */
  model: string;
  /** Where the price came from: a default of this version, or the machine config. */
  source: "default" | "config";
  input: number;
  cachedInput: number;
  cacheWrite: number;
  output: number;
}

const perMillionTokens = z.number().min(0).finite();

const modelPriceSchema = z
  .object({
    input: perMillionTokens,
    cachedInput: perMillionTokens,
    cacheWrite: perMillionTokens.optional(),
    output: perMillionTokens,
  })
  .strict();

/**
 * The `prices` section of the machine config: a price per model id, and per adapter the names
 * that adapter reports for a model id in the table. An entry replaces the default of the same
 * model id as a whole, so a corrected price is never half a default.
 */
export const pricesSchema = z
  .object({
    models: z.record(z.string().min(1), modelPriceSchema).default({}),
    aliases: z
      .record(z.string().min(1), z.record(z.string().min(1), z.string().min(1)))
      .default({}),
  })
  .strict();

export type PricesConfig = z.output<typeof pricesSchema>;

/**
 * The published prices of the models this repository's documents and examples name, per million
 * tokens. See the table at the head of this file for the page and the date each was read on.
 *
 * `gpt-6.3-sol` is named in docs/benchmarks.md and is **not** here: it is not on the OpenAI
 * price page. Claude Code's short names (`opus`, `sonnet`, `haiku`) are not model ids on
 * Anthropic's price page either; they are aliases a person maps.
 */
export const DEFAULT_MODEL_PRICES = {
  // Anthropic, read 2026-12-19. `cacheWrite` is the page's 5-minute cache write price.
  "claude-fable-5": {
    input: 10,
    cachedInput: 1,
    cacheWrite: 12.5,
    output: 50,
  },
  "claude-haiku-4-5": {
    input: 1,
    cachedInput: 0.1,
    cacheWrite: 1.25,
    output: 5,
  },
  // Read 2026-12-25: the price of a prompt of up to 100,000 tokens. A longer one costs five
  // times as much, which a machine that sends such prompts sets under `prices` in its config.
  "claude-haiku-5-5": {
    input: 0.1,
    cachedInput: 0.01,
    cacheWrite: 0.125,
    output: 0.5,
  },
  // OpenAI, read 2026-12-20: the standard tier at short context (up to 272,000 input tokens).
  // `cacheWrite` is the page's 30-minute cache write price. Long context and the other tiers
  // have their own rates, which a machine sets under `prices` in its config.
  "gpt-5.6-luna": {
    input: 0.2,
    cachedInput: 0.02,
    cacheWrite: 0.25,
    output: 1.2,
  },
  "gpt-6-luna": {
    input: 0.1,
    cachedInput: 0.01,
    cacheWrite: 0.125,
    output: 0.5,
  },
  "gpt-6-sol": { input: 2, cachedInput: 0.2, cacheWrite: 2.5, output: 10 },
  "gpt-6-astra": { input: 10, cachedInput: 1, cacheWrite: 12.5, output: 50 },
  "gpt-6.1-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  "gpt-6.1-terra": { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5 },
  "gpt-6.2-sol": { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10 },
  "gpt-6.2-astra": { input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40 },
  "gpt-6.3-astra": { input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40 },
  // Google, read 2026-12-25: the standard paid tier; thinking is part of the output. The page
  // gives a cache write the input price until 2027-01-12, and 1.25 times it on the Gemini 4
  // models from that day on.
  "gemini-4-carbon": { input: 4, cachedInput: 0.2, output: 20 },
  "gemini-4-neon": { input: 3, cachedInput: 0.15, output: 15 },
  "gemini-4-hydrogen": { input: 1.5, cachedInput: 0.075, output: 7.5 },
  "gemini-helium": { input: 1.5, cachedInput: 0.075, output: 7.5 },
} satisfies Readonly<Record<string, ModelPrice>>;

/** The prices in force on this machine: the defaults, with the config's entries over them. */
export interface PriceTable {
  /** Model id to its price. */
  models: Record<string, PricedModel>;
  /** Adapter name to the names it reports for a model id of `models`. */
  aliases: Record<string, Record<string, string>>;
}

function priced(
  model: string,
  price: ModelPrice,
  source: PricedModel["source"],
): PricedModel {
  return {
    model,
    source,
    input: price.input,
    cachedInput: price.cachedInput,
    cacheWrite: price.cacheWrite ?? price.input,
    output: price.output,
  };
}

/** The price table of a machine: the defaults, with the config's `prices` over them. */
export function resolvePrices(config?: PricesConfig): PriceTable {
  const models: Record<string, PricedModel> = {};
  for (const [model, price] of Object.entries(DEFAULT_MODEL_PRICES))
    models[model] = priced(model, price, "default");
  for (const [model, price] of Object.entries(config?.models ?? {}))
    models[model] = priced(model, price, "config");
  return { models, aliases: config?.aliases ?? {} };
}

/** A trailing date, as agents append to a model id (`-20251001`). */
const DATED = /^(.+)-\d{8}$/;

/** The ids a recorded model name is looked up under, in order (see the head of this file). */
function candidates(model: string): string[] {
  const slash = model.lastIndexOf("/");
  const withoutPrefix =
    slash >= 0 && slash < model.length - 1 ? model.slice(slash + 1) : undefined;
  const out: string[] = [model];
  if (withoutPrefix !== undefined) out.push(withoutPrefix);
  for (const id of [model, withoutPrefix]) {
    const undated = id === undefined ? null : DATED.exec(id);
    if (undated?.[1] !== undefined) out.push(undated[1]);
  }
  return [...new Set(out)];
}

/**
 * The price of the model a turn recorded, or undefined when the table names none. `adapter` only
 * chooses the alias table; a model id is matched the same way on every adapter.
 */
export function priceOf(
  table: PriceTable,
  adapter: string,
  model: string | undefined,
): PricedModel | undefined {
  if (model === undefined || model === "") return undefined;
  const aliases = table.aliases[adapter];
  for (const candidate of candidates(model)) {
    const aliased = aliases?.[candidate];
    const found = table.models[aliased ?? candidate];
    if (found !== undefined) return found;
  }
  return undefined;
}
