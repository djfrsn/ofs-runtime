import { getTask } from "../../runtime/api.js";
import { cancelTask } from "../../runtime/human.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal, withRuntime } from "../shared.js";

/** Who cancels and why, as `cancelTask` takes it. */
type Cancellation = NonNullable<Parameters<typeof cancelTask>[2]>;

/** `ofs cancel <task> [--reason "..."]` */
export const cancelCommand: CliCommand = {
  register(program, context) {
    program
      .command("cancel")
      .description("Cancel a task that has not finished")
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--reason <text>", "why (kept in the log)")
      .action((taskId: string, opts: { reason?: string }) =>
        withRuntime(context, async (runtime) => {
          const terminal = humanTerminal(context, runtime, "cancel a task");
          const cancellation: Cancellation = { ...terminal };
          if (opts.reason !== undefined) cancellation.reason = opts.reason;
          // The factory's `x-ofs.finally` steps run in this process when no runtime process
          // holds the task, so the command can take as long as they do (docs/cli.md).
          cancellation.onFinallyStep = (step) =>
            context.io.stdout(`  finally ${step.name}: ${step.command}\n`);
          const task = await cancelTask(runtime, taskId, cancellation);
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
