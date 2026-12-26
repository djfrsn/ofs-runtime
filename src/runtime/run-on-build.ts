/** One run of a task by `ofs start`, on the build of the factory the task runs under. */
import type { RunOutcome, RunSignals } from "../exec/executor.js";
import type { RegisteredFactory } from "../registry/config.js";
import { telemetry } from "../telemetry/telemetry.js";
import { recorded } from "./recording.js";
import type { Runtime } from "./runtime.js";

export async function runOnBuild(
  runtime: Runtime,
  entry: RegisteredFactory,
  taskId: string,
  signals: RunSignals,
): Promise<RunOutcome> {
  const { slotWaitedMs = 0 } = signals;
  return recorded(runtime, { factory: entry.id, task: taskId }, async () => {
    telemetry.waited("slot.wait", Date.now() - slotWaitedMs);
    const use = await telemetry.span("factory.load", {}, () =>
      runtime.useFor(entry, taskId),
    );
    try {
      return await use.build.executor.run(taskId, signals);
    } finally {
      await use.done();
    }
  });
}
