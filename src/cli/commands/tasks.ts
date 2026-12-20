import type { TasksFlags } from "../actions/tasks.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs tasks [--factory F] [--json]`: the tasks of the factory chosen by `--factory` or the
 * current directory; of every factory when the current directory chooses none.
 */
export const tasksCommand: CliCommand = {
  register(program, context) {
    program
      .command("tasks")
      .description("List tasks (of one factory, or of all when none is chosen)")
      .option("--factory <factory>", "factory name, id or path")
      .option("--json", "print as JSON")
      .action(async (opts: TasksFlags) => {
        const { tasksAction } = await import("../actions/tasks.js");
        await tasksAction(context, opts);
      });
  },
};
