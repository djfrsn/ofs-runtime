/**
 * The agent and the model that write a task's title: an adapter the factory's own workers run on,
 * so that it is signed in wherever the task can run, and the cheapest model that adapter offers in
 * the price table (`src/harness/prices.ts`, the machine's `prices` over it).
 */
import { modelVariable } from "../harness/env.js";
import { priceOf, resolvePrices, type PriceTable } from "../harness/prices.js";
import type { EffectiveWorker } from "../model/types.js";
import type { MachineConfig } from "../registry/config.js";

/**
 * How the ids of an adapter's models begin, for the adapters that offer one provider's. Any other
 * adapter offers what its machine was set up for, of which the factory's workers are the witness.
 */
const OFFERS = new Map([
  ["claude-code", "claude-"],
  ["codex", "gpt-"],
]);

/** What a title costs is mostly its prompt; the two prices are close to one ratio everywhere. */
const costOf = (price: { input: number; output: number }) =>
  price.input + price.output;

function cheapest(table: PriceTable, prefix: string): string | undefined {
  return Object.values(table.models)
    .filter(({ model }) => model.startsWith(prefix))
    .toSorted(
      (a, b) => costOf(a) - costOf(b) || a.model.localeCompare(b.model),
    )[0]?.model;
}

/** The model of the workers on `adapter` with the lowest known price, else the first one's. */
function workersModel(
  table: PriceTable,
  adapter: string,
  models: readonly string[],
): string {
  const priced = models.flatMap((model) => {
    const price = priceOf(table, adapter, model);
    return price === undefined ? [] : [{ model, cost: costOf(price) }];
  });
  const [least] = priced.toSorted((a, b) => a.cost - b.cost);
  return least?.model ?? models[0] ?? "";
}

export interface TitleAgent {
  adapter: string;
  /**
   * The models to ask, the first one first. The second is one the factory's workers run on, for an
   * account that does not have the first.
   */
  models: [string, ...string[]];
}

/** Undefined for a factory without a worker. */
export function titleAgent(
  factory: {
    foreman: string;
    workers: Record<string, Pick<EffectiveWorker, "harness">>;
  },
  config: Pick<MachineConfig, "defaultHarness" | "prices">,
  env: NodeJS.ProcessEnv,
): TitleAgent | undefined {
  const workers = Object.values(factory.workers).map(({ harness }) => harness);
  const foreman = factory.workers[factory.foreman]?.harness;
  const adapter = workers.some(({ type }) => type === config.defaultHarness)
    ? config.defaultHarness
    : (foreman ?? workers[0])?.type;
  if (adapter === undefined) return undefined;
  // The machine names one model for everything this agent does.
  const named = (env[modelVariable(adapter)] ?? "").trim();
  if (named !== "") return { adapter, models: [named] };
  const table = resolvePrices(config.prices);
  const own = workersModel(
    table,
    adapter,
    workers.filter(({ type }) => type === adapter).map(({ model }) => model),
  );
  const prefix = OFFERS.get(adapter);
  const least = prefix === undefined ? undefined : cheapest(table, prefix);
  return {
    adapter,
    models: least === undefined || least === own ? [own] : [least, own],
  };
}
