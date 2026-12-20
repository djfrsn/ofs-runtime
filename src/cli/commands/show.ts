import type { ShowFlags } from "../actions/show.js";
import type { CliCommand } from "../context.js";

/** `ofs show <task> [--json]`: status, position, open gate, outputs. */
export const showCommand: CliCommand = {
  register(program, context) {
    program
      .command("show")
      .description(
        "Show a task: status, position, branches and commits, open gates and outputs",
      )
      .argument("<task>", "task id")
      .option("--json", "print as JSON")
      .action(async (taskId: string, opts: ShowFlags) => {
        const { showAction } = await import("../actions/show.js");
        await showAction(context, taskId, opts);
      });
  },
};
