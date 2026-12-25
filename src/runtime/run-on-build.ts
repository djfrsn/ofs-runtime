/** One run of a task by `ofs start`, on the build of the factory the task runs under. */
import type { RunOutcome, RunSignals } from "../exec/executor.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { Runtime } from "./runtime.js";

export async function runOnBuild(
  runtime: Runtime,
  entry: RegisteredFactory,
  taskId: string,
  signals: RunSignals,
): Promise<RunOutcome> {
  const use = await runtime.useFor(entry, taskId);
  try {
    return await use.build.executor.run(taskId, signals);
  } finally {
    await use.done();
  }
}
