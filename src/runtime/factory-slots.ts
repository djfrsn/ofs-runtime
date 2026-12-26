/**
 * How many tasks a factory may run at once: the number a person gave it in its queue
 * (`ofs queue slots total`, docs/queue.md), or its part of what those numbers leave of
 * `limits.parallelRuns`, which the factories without one share. All of them together never run more
 * than `limits.parallelRuns`: every request for a slot carries it (`SlotsAsked.machine`).
 */
import type { Store } from "../exec/store.js";
import { fieldsOf, type Queue, queueOf } from "../queue/model.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { configuredSlots, shareOf } from "../registry/limits-config.js";

/** The limits of the machine's config, with the factories they do not hold for. */
export type RunLimits = MachineConfig["limits"] & {
  /** The ids of the factories that have a number of their own. */
  apart?: ReadonlySet<string>;
  /** What their numbers leave of `parallelRuns` for the others to share; absent: all of it. */
  left?: number;
};

/** Why nothing of a factory starts while the numbers of others leave it no slot (`left`). */
export const NO_SLOT_LEFT =
  "no slot is left for it: other factories have all of limits.parallelRuns as numbers of their own";

/** The slots a factory without a number of its own has now: its part of what is left. */
export const slotsLeft = (entry: RegisteredFactory, limits: RunLimits) =>
  Math.min(configuredSlots(entry, limits), limits.left ?? Infinity);

type Numbers = Pick<
  Queue,
  "total" | "own" | "benchmarks" | "automations" | "repairs"
>;

/** The factory's number and what of it is kept for other work. */
export const numbersOf = (
  entry: RegisteredFactory,
  store: Store | undefined,
  limits: RunLimits,
): Numbers =>
  queueOf(
    fieldsOf(store?.queue.fields("queue") ?? []),
    slotsLeft(entry, limits),
  );

type StoreOf = (entry: RegisteredFactory) => Store | undefined;

/** The number of every factory that has its own. A store that cannot be read has none. */
function ownNumbers(
  { factories, limits }: Pick<MachineConfig, "factories" | "limits">,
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

const sumOf = (own: ReadonlyMap<string, number>): number =>
  [...own.values()].reduce((all, one) => all + one, 0);

export function runLimits(config: MachineConfig, storeOf: StoreOf): RunLimits {
  const own = ownNumbers(config, storeOf);
  const { limits } = config;
  return {
    ...limits,
    apart: new Set(own.keys()),
    left: Math.max(0, limits.parallelRuns - sumOf(own)),
  };
}

/** How many tasks may run at once, over all factories. */
export function slotLimit(config: MachineConfig, storeOf: StoreOf): number {
  const own = ownNumbers(config, storeOf);
  const { parallelRuns } = config.limits;
  return own.size > 0 && own.size === config.factories.length
    ? Math.min(parallelRuns, sumOf(own))
    : parallelRuns;
}

/** What the other factories of the machine have, when the number of one is set. */
export interface SlotsBeside {
  /** `limits.parallelRuns`. */
  limit: number;
  /** The slots that are other factories' own. */
  taken: number;
  /** The names of the others that have no number of their own. */
  sharing: string[];
}

export function slotsBeside(
  { id }: RegisteredFactory,
  { factories, limits }: MachineConfig,
  storeOf: StoreOf,
): SlotsBeside {
  const others = factories.filter((one) => one.id !== id);
  const own = ownNumbers({ factories: others, limits }, storeOf);
  return {
    limit: limits.parallelRuns,
    taken: sumOf(own),
    sharing: others.filter((one) => !own.has(one.id)).map(({ name }) => name),
  };
}

/** A sentence for each number of slots that does not hold as it is written. */
export function limitWarnings(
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
  const all = sumOf(own);
  const { parallelRuns } = limits;
  if (all > parallelRuns)
    said.push(
      `the factories' own numbers of slots are ${all} together, and no more than ${parallelRuns} tasks run at once (limits.parallelRuns): raise it, or lower a number (ofs queue slots total)`,
    );
  const without = factories.filter(({ id }) => !own.has(id));
  if (all >= parallelRuns && without.length > 0)
    said.push(
      `no slot is left for ${without.map(({ name }) => name).join(", ")}: other factories have all of limits.parallelRuns, ${parallelRuns}, as numbers of their own (ofs queue slots total)`,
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
  /** The most slots in use at once on the machine, whosever they are; absent: no such limit. */
  machine?: number;
}

export function slotsAsked(
  entry: RegisteredFactory,
  store: Store | undefined,
  limits: RunLimits,
): SlotsAsked {
  const { own, total, repairs } = numbersOf(entry, store, limits);
  const machine = limits.parallelRuns;
  if (own) {
    const limit = Math.min(total, machine);
    return {
      limit,
      // A number above the machine's still leaves tasks one slot.
      keep: Math.min(repairs, limit - 1),
      counts: (id) => id === entry.id,
      machine,
    };
  }
  const { apart = new Set() } = limits;
  const share = shareOf(entry, limits);
  return {
    limit: limits.left ?? machine,
    ...(share !== undefined && { share }),
    counts: (id) => !apart.has(id),
    machine,
  };
}
