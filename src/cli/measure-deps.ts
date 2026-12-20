/**
 * The runtime assembly `ofs score` and `ofs bench` run on, assembled when the command runs and
 * not when it is registered: registering a command imports nothing of its implementation
 * (decision D-start-1). `openFactory` is the whole of `MeasureDeps`, so one method is enough to
 * keep `src/runtime/measure.ts` (and with it the agent driver and the registry) out of the
 * registration path.
 */
import type { MeasureDeps, MeasureFactory } from "../measure/deps.js";
import { invocationRuntimeOptions, type CliContext } from "./context.js";

export function lazyRuntimeMeasureDeps(context: CliContext): MeasureDeps {
  return {
    async openFactory(selector: string | undefined): Promise<MeasureFactory> {
      const { runtimeMeasureDeps } = await import("../runtime/measure.js");
      return runtimeMeasureDeps(
        invocationRuntimeOptions(context.options),
      ).openFactory(selector);
    },
  };
}
