import type { ShowFlags } from "../actions/show.js";
import type { CliCommand } from "../context.js";

/** `ofs show <task> [--json] [--times] [--wide]`: status, position, open gate, outputs; or where its time went. */
export const showCommand: CliCommand = {
  register(program, context) {
    program
      .command("show")
      .description(
        "Show a task: status, position, branches and commits, open gates and outputs",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--json", "print as JSON")
      .option(
        "--times",
        "print where the task's time went instead: per stage visit, the agent's model and tools, checks, gates, waiting, and the commands that took the most time",
      )
      .option(
        "--wide",
        "with --times: print every command whole instead of cut to one line that fits a terminal",
      )
      .action(async (taskId: string, opts: ShowFlags) => {
        const { showAction } = await import("../actions/show.js");
        await showAction(context, taskId, opts);
      });
  },
};
