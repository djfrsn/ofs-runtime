import type { CleanFlags } from "../actions/clean.js";
import type { CliCommand } from "../context.js";
import { oldOption } from "../old-option.js";

/** `ofs clean [<task> | --all] [--force] [--json]` */
export const cleanCommand: CliCommand = {
  register(program, context) {
    program
      .command("clean")
      .description(
        "Remove the worktrees and scratch folders of finished tasks (branches, state and log are kept)",
      )
      .argument(
        "[task]",
        "a completed, failed or cancelled task: its id, or a ticket key only one task carries",
      )
      .option(
        "--all",
        "every completed, failed and cancelled task of every factory",
      )
      .addOption(oldOption("--finished", "--all"))
      .option("--force", "also remove worktrees with uncommitted changes")
      .option("--json", "print the result as JSON")
      .action(async (taskId: string | undefined, opts: CleanFlags) => {
        const { cleanAction } = await import("../actions/clean.js");
        await cleanAction(context, taskId, opts);
      });
  },
};
