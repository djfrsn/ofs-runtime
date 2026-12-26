/**
 *   GET /api/slots   the registered factories, each with its number of slots and how many are in use
 *                    (docs/queue.md), and how many this machine has in all
 *
 * Read from the machine config, `runtime.db` and the factories' stores, opened read-only.
 */
import type { MachineConfig } from "../../../registry/config.js";
import {
  numbersOf,
  runLimits,
  slotLimit,
  slotsLeft,
} from "../../../runtime/factory-slots.js";
import type { UiContext } from "../context.js";
import type { Route } from "../routes.js";
import type { SlotsResponse } from "./slots-types.js";

function slots(ctx: UiContext): SlotsResponse {
  const { home } = ctx;
  const now = ctx.nowIso();
  let config: MachineConfig;
  try {
    config = home.config();
  } catch {
    // What is wrong with the file may quote its lines: `ofs doctor` says it, this answer does not.
    return { now, factories: [] };
  }
  const held = home.machine().slots;
  const limits = runLimits(config, (entry) => home.tryStore(entry));
  const factories: SlotsResponse["factories"] = [];
  const unreadable: { id: string; name: string }[] = [];
  for (const entry of config.factories) {
    const { id, name } = entry;
    try {
      const store = home.storeOrNone(entry);
      const of = numbersOf(entry, store, limits);
      factories.push({
        id,
        name,
        running: held.filter(({ factoryId }) => factoryId === id).length,
        slots: of.own ? of.total : slotsLeft(entry, limits),
        own: of.own,
        reserved: of.benchmarks + of.automations + of.repairs,
        version: store?.queue.version() ?? 0,
      });
    } catch {
      // Why may name a folder of this machine: `ofs doctor` says it, this answer does not.
      unreadable.push({ id, name });
    }
  }
  return {
    now,
    factories,
    ...(unreadable.length > 0 && { unreadable }),
    total: slotLimit(config, (entry) => home.tryStore(entry)),
  };
}

export const routes: Route[] = [
  { pattern: /^\/api\/slots$/, handle: ({ ctx }) => slots(ctx) },
];
