/**
 * The machine's work pool as a runtime hands it to its executors, loaded when it is first used:
 * a command that assembles a factory and runs nothing (`ofs doctor`) loads none of the pool.
 */
import type { WorkGate } from "../exec/work.js";
import type { WorkTiming } from "./work-pool.js";

/** `limits.work` as the machine's config has it; `units` left out is one a core. */
interface ConfiguredWork {
  limits: {
    work: {
      units?: number | undefined;
      size: "fixed" | "learn";
      weights: "learn" | "declared";
    };
  };
}

export function configuredWork(
  env: NodeJS.ProcessEnv,
  config: ConfiguredWork,
  timing: WorkTiming = {},
): WorkGate {
  let loaded: WorkGate | undefined;
  const load = async (): Promise<WorkGate> => {
    const { machineWork } = await import("./work-gate.js");
    const { settingsOf } = await import("./work-settings.js");
    loaded ??= machineWork(env, settingsOf(config.limits.work), timing);
    return loaded;
  };
  return {
    enter: async (ask, signal) => (await load()).enter(ask, signal),
    // Before the pool is loaded the first call starts loading it and reports no wait: the
    // executor makes that call when a turn starts, long before a limit of the turn is read.
    waitedSince(taskId, since) {
      if (loaded !== undefined) return loaded.waitedSince(taskId, since);
      void load().catch(() => undefined);
      return 0;
    },
  };
}
