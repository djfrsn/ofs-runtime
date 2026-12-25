/** One run of a task by `ofs start`, on the build of the factory's files it belongs on. */
import type { RunOutcome, RunSignals } from "../exec/executor.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { Runtime } from "./runtime.js";

/**
 * Runs the task on a build of the files as they are now; a task still running on an older one
 * keeps it. Read from the task's own source: a branch task stays on its commit (415).
 */
export async function runOnBuild(
  runtime: Runtime,
  entry: RegisteredFactory,
  taskId: string,
  signals: RunSignals,
): Promise<RunOutcome> {
  const use = await runtime.use(entry, taskId);
  try {
    return await use.build.executor.run(taskId, signals);
  } finally {
    await use.done();
  }
}
