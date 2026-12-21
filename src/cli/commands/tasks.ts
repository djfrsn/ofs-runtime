import type { TasksFlags } from "../actions/tasks.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs tasks [--factory F] [--ticket K] [--json]`: the tasks of the factory chosen by `--factory`
 * or the current directory; of every factory when the current directory chooses none. `--ticket`
 * keeps only the tasks that carry that ticket key.
 */
export const tasksCommand: CliCommand = {
  register(program, context) {
    program
      .command("tasks")
      .description("List tasks (of one factory, or of all when none is chosen)")
      .option("--factory <factory>", "factory name, id or path")
      .option(
        "--ticket <key>",
        "only the tasks that carry this ticket key (several tasks may carry one key)",
      )
      .option("--json", "print as JSON")
      .action(async (opts: TasksFlags) => {
        const { tasksAction } = await import("../actions/tasks.js");
        await tasksAction(context, opts);
      });
  },
};
