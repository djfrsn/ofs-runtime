/** The work of `ofs resume`; `src/cli/commands/resume.ts` declares the command. */
import { FINALLY_LOG_TYPES, pendingFinally } from "../../exec/finally-steps.js";
import { getTask } from "../../runtime/api.js";
import { readFinallySteps } from "../../runtime/finally.js";
import { locateTask } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { continueHere } from "../continue.js";
import { formatGate, formatRepositories, withRuntime } from "../shared.js";

export interface ResumeFlags {
  json?: boolean;
}

/**
 * Whether the task's last end still owes some of the factory's `x-ofs.finally` steps: the crash
 * rule (docs/execution.md). A terminal task with none owed needs no run here; one that does is
 * completed by this process, the same as `ofs start` would (`Executor.run`, `runnable`).
 */
function owesFinally(runtime: Runtime, taskId: string): boolean {
  const { entry, store } = locateTask(runtime, taskId);
  const steps = readFinallySteps(entry.path);
  if (steps.length === 0) return false;
  return pendingFinally(store.eventsOf(taskId, FINALLY_LOG_TYPES), steps);
}

export function resumeAction(
  context: CliContext,
  taskId: string,
  opts: ResumeFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const task = getTask(runtime, taskId);
    if (
      !opts.json &&
      ["completed", "failed", "cancelled"].includes(task.status) &&
      !owesFinally(runtime, task.id)
    ) {
      io.stdout(
        `task ${task.id} is ${task.status}${task.status === "failed" ? `; retry it with: ofs retry ${task.id}` : ""}\n`,
      );
      if (task.status === "completed")
        io.stdout(formatRepositories(task.repositories));
      return task.status === "completed" ? EXIT.ok : EXIT.failed;
    }
    if (!opts.json && task.openGates.length > 0) {
      io.stdout(`task ${task.id} waits at a gate; answer it first\n`);
      for (const gate of task.openGates) io.stdout(formatGate(gate));
      return EXIT.ok;
    }
    // Runs here even when a runtime process is alive: the task's lease keeps one runner per task.
    return continueHere(runtime, io, task.id, opts.json === true);
  });
}
