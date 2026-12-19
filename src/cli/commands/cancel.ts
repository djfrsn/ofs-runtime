import { getTask } from "../../runtime/api.js";
import { cancelTask } from "../../runtime/human.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal, withRuntime } from "../shared.js";

/** `ofs cancel <task> [--reason "..."]` */
export const cancelCommand: CliCommand = {
  register(program, context) {
    program
      .command("cancel")
      .description("Cancel a task that has not finished")
      .argument("<task>", "task id")
      .option("--reason <text>", "why (kept in the log)")
      .action((taskId: string, opts: { reason?: string }) =>
        withRuntime(context, (runtime) => {
          const terminal = humanTerminal(context, runtime, "cancel a task");
          const task = cancelTask(runtime, taskId, {
            ...terminal,
            ...(opts.reason !== undefined ? { reason: opts.reason } : {}),
          });
          context.io.stdout(
            `task ${task.id} in ${task.factory.name} is ${task.status}\n`,
          );
          if (getTask(runtime, task.id).repositories.some((w) => w.present)) {
            context.io.stdout(
              `  its worktree is kept until you run: ofs clean ${task.id} (the branch stays after that too)\n`,
            );
          }
          return EXIT.ok;
        }),
      );
  },
};
