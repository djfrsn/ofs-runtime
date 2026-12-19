import { getTask } from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import {
  continueHere,
  formatGate,
  formatRepositories,
  withRuntime,
} from "../shared.js";

/** `ofs resume <task> [--json]`: continue a queued, answered or interrupted task here. */
export const resumeCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("resume")
      .description(
        "Continue a task here: queued, after a gate answer, or left running by a process that stopped",
      )
      .argument("<task>", "task id")
      .option("--json", "print the result as JSON")
      .action((taskId: string, opts: { json?: boolean }) =>
        withRuntime(context, async (runtime) => {
          const task = getTask(runtime, taskId);
          if (
            !opts.json &&
            ["completed", "failed", "cancelled"].includes(task.status)
          ) {
            io.stdout(
              `task ${task.id} is ${task.status}${task.status === "failed" ? `; retry it with: ofs retry ${task.id}` : ""}\n`,
            );
            if (task.status === "completed")
              io.stdout(formatRepositories(task.id, task.repositories));
            return task.status === "completed" ? EXIT.ok : EXIT.failed;
          }
          if (!opts.json && task.openGates.length > 0) {
            io.stdout(`task ${task.id} waits at a gate; answer it first\n`);
            for (const gate of task.openGates) io.stdout(formatGate(gate));
            return EXIT.ok;
          }
          // Runs here even when a runtime process is alive: the task's lease keeps one runner per task.
          return continueHere(runtime, io, task.id, opts.json === true);
        }),
      );
  },
};
