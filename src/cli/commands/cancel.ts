import type { CancelFlags } from "../actions/cancel.js";
import type { CliCommand } from "../context.js";

/** `ofs cancel <task> [--reason "..."] [--as <delegate>]` */
export const cancelCommand: CliCommand = {
  register(program, context) {
    program
      .command("cancel")
      .description("Cancel a task that has not finished")
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--reason <text>", "why (kept in the log)")
      .option(
        "--as <delegate>",
        "cancel as a delegate the machine config gives this command for the task's factory (`delegates.<name>.commands`)",
      )
      .action(async (taskId: string, opts: CancelFlags) => {
        const { cancelAction } = await import("../actions/cancel.js");
        await cancelAction(context, taskId, opts);
      });
  },
};
