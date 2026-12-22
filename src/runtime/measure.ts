/** Connects `ofs score` and `ofs bench` (`src/measure`) to the runtime assembly. */
import { MemorySessionTable } from "../harness/session-table.js";
import type { MeasureDeps, MeasureFactory } from "../measure/deps.js";
import { commandActor } from "./actor.js";
import { chooseFactory } from "./api.js";
import { openRuntime, type RuntimeOptions } from "./runtime.js";

/** `forge:owner/name` and `owner/name` keys of the machine config, as `owner/name` -> checkout path. */
function checkoutMap(
  checkouts: Readonly<Record<string, string>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, path] of Object.entries(checkouts)) {
    out[key] = path;
    const bare = key.includes(":") ? key.slice(key.indexOf(":") + 1) : key;
    if (!(bare in out)) out[bare] = path;
  }
  return out;
}

/**
 * `MeasureDeps` backed by the machine config and registry: the factory is chosen as every other
 * command chooses it, judges and benchmark trials get their own drivers (same adapters and
 * permission policy as the factory, separate in-memory session tables).
 */
export function runtimeMeasureDeps(options: RuntimeOptions = {}): MeasureDeps {
  return {
    async openFactory(selector): Promise<MeasureFactory> {
      const runtime = openRuntime(options);
      try {
        const entry = await chooseFactory(runtime, selector);
        const prepared = await runtime.prepare(entry);
        const createDriver = prepared.createDriver;
        if (!createDriver)
          throw new Error(`factory ${entry.name} has no driver factory`);
        const config = runtime.config();
        return {
          factory: prepared.effective,
          store: prepared.store,
          createDriver: () => createDriver(new MemorySessionTable()),
          checkouts: checkoutMap(config.checkouts),
          defaultHarnessType: config.defaultHarness,
          env: runtime.env,
          // A benchmark's commands get the cleaned environment a run's commands get (239).
          commands: { parent: runtime.env, pass: config.commands.env.pass },
          actor: commandActor(runtime),
          close: () => runtime.close(),
        };
      } catch (error) {
        await runtime.close();
        throw error;
      }
    },
  };
}
