import type { CliCommand } from "../context.js";

/** `ofs rename <task> "<name>"` */
export const renameCommand: CliCommand = {
  register(program, context) {
    program
      .command("rename")
      .description(
        "Change a task's name, the label people see; a task in any state has one",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .argument(
        "<name>",
        'the new name, one line of at most 100 characters; "" takes the name away',
      )
      .action(async (taskId: string, name: string) => {
        const { renameAction } = await import("../actions/rename.js");
        await renameAction(context, taskId, name);
      });
  },
};
