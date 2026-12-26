/** The work of `ofs resume`; `src/cli/commands/resume.ts` declares the command. */
import { getTask } from "../../runtime/api.js";
import { taskFinallySteps } from "../../runtime/finally.js";
import { locateTask } from "../../runtime/records.js";
import { whyNot } from "../../runtime/why-not.js";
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
    const { store } = locateTask(runtime, task.id);
    // A task whose end still owes `x-ofs.finally` steps is not `finished` here: this process runs
    // them, as `ofs start` would (the crash rule, docs/execution.md).
    const { is } = whyNot(store, task.id, {
      steps: () => taskFinallySteps(store, task.id),
    });
    if (!opts.json && is === "finished") {
      io.stdout(
        `${named} is ${task.status}${task.status === "failed" ? `; retry it with: ofs retry ${task.id}` : ""}\n`,
      );
      if (task.status === "completed")
        io.stdout(formatRepositories(task.repositories));
      return task.status === "completed" ? EXIT.ok : EXIT.failed;
    }
    if (!opts.json && is === "gate") {
      io.stdout(`${named} waits at a gate; answer it first\n`);
      for (const gate of task.openGates) io.stdout(formatGate(gate));
      return EXIT.ok;
    }
    // Runs here even when a runner is alive: the task's lease keeps one runner per task.
    return continueHere(runtime, io, task.id, opts.json === true);
  });
}
