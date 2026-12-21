/** The work of `ofs resume`; `src/cli/commands/resume.ts` declares the command. */
import { FINALLY_LOG_TYPES, pendingFinally } from "../../exec/finally-steps.js";
import { getTask } from "../../runtime/api.js";
import { readFinallySteps } from "../../runtime/finally.js";
import { locateTask } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { continueHere } from "../continue.js";
import {
  formatGate,
  formatRepositories,
  taskName,
  withRuntime,
} from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface ResumeFlags {
  json?: boolean;
}

/**
 * Whether the task's last end still owes some of the factory's `x-ofs.finally` steps: the crash
 * rule (docs/execution.md). A terminal task with none owed needs no run here; one that does is
 * completed by this process, the same as `ofs start` would (`Executor.run`, `runnable`).
 */
async function owesFinally(runtime: Runtime, taskId: string): Promise<boolean> {
  const { entry, store } = locateTask(runtime, taskId);
  // The steps of the task's own source, a branch task's commit (D-ref-2). A source that cannot
  // be read is not taken for "nothing owed": the run goes ahead and says why it cannot.
  const root = await runtime.source(entry, taskId, false).then(
    (read) => read.root,
    () => undefined,
  );
  if (root === undefined) return true;
  const steps = readFinallySteps(root);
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
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const task = getTask(runtime, await taskIdOf(runtime, taskId, runtime));
    // Every line names the task as a run does: its id with its ticket key beside it.
    const named = taskName(task.id, task.ticket);
    if (
      !opts.json &&
      ["completed", "failed", "cancelled"].includes(task.status) &&
      !(await owesFinally(runtime, task.id))
    ) {
      io.stdout(
        `${named} is ${task.status}${task.status === "failed" ? `; retry it with: ofs retry ${task.id}` : ""}\n`,
      );
      if (task.status === "completed")
        io.stdout(formatRepositories(task.repositories));
      return task.status === "completed" ? EXIT.ok : EXIT.failed;
    }
    if (!opts.json && task.openGates.length > 0) {
      io.stdout(`${named} waits at a gate; answer it first\n`);
      for (const gate of task.openGates) io.stdout(formatGate(gate));
      return EXIT.ok;
    }
    // Runs here even when a runtime process is alive: the task's lease keeps one runner per task.
    return continueHere(runtime, io, task.id, opts.json === true);
  });
}
