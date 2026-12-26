/**
 * How many tasks a factory may run at once: the number a person gave it in its queue
 * (`ofs queue slots total`, docs/queue.md), or its part of `limits.parallelRuns`, which the
 * factories without a number of their own share as before.
 */
import type { Store } from "../exec/store.js";
import { fieldsOf, type Queue, queueOf } from "../queue/model.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { configuredSlots, shareOf } from "../registry/limits-config.js";

/** The limits of the machine's config, with the factories they do not hold for. */
export type RunLimits = MachineConfig["limits"] & {
  /** The ids of the factories that have a number of their own. */
  apart?: ReadonlySet<string>;
};

type Numbers = Pick<
  Queue,
  "total" | "own" | "benchmarks" | "automations" | "repairs"
>;

/** The factory's number and what of it is kept for other work. */
export const numbersOf = (
  entry: RegisteredFactory,
  store: Store | undefined,
  limits: MachineConfig["limits"],
): Numbers =>
  queueOf(
    fieldsOf(store?.queue.fields("queue") ?? []),
    configuredSlots(entry, limits),
  );

type StoreOf = (entry: RegisteredFactory) => Store | undefined;

/** The number of every factory that has its own. A store that cannot be read has none. */
function ownNumbers(
  { factories, limits }: MachineConfig,
  storeOf: StoreOf,
): Map<string, number> {
  const own = new Map<string, number>();
  for (const entry of factories) {
    try {
      const numbers = numbersOf(entry, storeOf(entry), limits);
      if (numbers.own) own.set(entry.id, numbers.total);
    } catch {
      // The runner says what is wrong with it, and starts nothing of it.
    }
  }
  return own;
}

export const runLimits = (
  config: MachineConfig,
  storeOf: StoreOf,
): RunLimits => ({
  ...config.limits,
  apart: new Set(ownNumbers(config, storeOf).keys()),
});

/** How many tasks may run at once, over all factories. */
export function slotLimit(config: MachineConfig, storeOf: StoreOf): number {
  const own = ownNumbers(config, storeOf);
  const shared =
    own.size > 0 && own.size === config.factories.length
      ? 0
      : config.limits.parallelRuns;
  return [...own.values()].reduce((all, one) => all + one, shared);
}

/** A sentence for each limit of the config that holds for nothing any more. */
export function ignoredLimits(
  config: MachineConfig,
  storeOf: StoreOf,
): string[] {
  const { factories, limits } = config;
  const own = ownNumbers(config, storeOf);
  const said = factories.flatMap((entry) => {
    const number = own.get(entry.id);
    if (number === undefined || shareOf(entry, limits) === undefined) return [];
    const key =
      limits.factories[entry.id] === undefined ? entry.name : entry.id;
    return [
      `limits.factories.${key} is ignored: ${entry.name} has its own number of slots, ${number} (ofs queue slots total); remove it`,
    ];
  });
  if (own.size > 0 && own.size === factories.length)
    said.push(
      `limits.parallelRuns is ignored: every factory has its own number of slots (ofs queue slots total)`,
    );
  return said;
}

/** What a request for a slot says of the factory's part of the slots. */
export interface SlotsAsked {
  /** The most slots in use at once, of those that count. */
  limit: number;
  /** The factory's part of a limit it shares. */
  share?: number;
  /** The factories whose slots count toward the limit; absent: all. */
  counts?: (factoryId: string) => boolean;
  /** Slots of the limit that only a repair may take. */
  keep?: number;
}

export function slotsAsked(
  entry: RegisteredFactory,
  store: Store | undefined,
  limits: RunLimits,
): SlotsAsked {
  const { own, total, repairs } = numbersOf(entry, store, limits);
  if (own)
    return { limit: total, keep: repairs, counts: (id) => id === entry.id };
  const { apart = new Set() } = limits;
  const share = shareOf(entry, limits);
  return {
    limit: limits.parallelRuns,
    ...(share !== undefined && { share }),
    counts: (id) => !apart.has(id),
  };
}
