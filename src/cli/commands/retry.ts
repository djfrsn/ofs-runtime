import type { RetryFlags } from "../actions/retry.js";
import type { CliCommand } from "../context.js";

/** `ofs retry <task> [--note "..."] [--as <delegate>] [--no-run] [--json]` */
export const retryCommand: CliCommand = {
  register(program, context) {
    program
      .command("retry")
      .description(
        "Retry a failed task from the step that failed, then continue it here (unless a runner runs it)",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--note <text>", "a note for the log")
      .option(
        "--as <delegate>",
        "retry as a delegate the machine config gives this command for the task's factory (`delegates.<name>.commands`)",
      )
      .option("--no-run", "only mark the task for retry")
      .option("--json", "print the result as JSON")
      .action(async (taskId: string, opts: RetryFlags) => {
        const { retryAction } = await import("../actions/retry.js");
        await retryAction(context, taskId, opts);
      });
  },
};
