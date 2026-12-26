import type { ReopenFlags } from "../actions/reopen.js";
import type { CliCommand } from "../context.js";
import { oldOption } from "../old-option.js";

/** `ofs reopen <task> --note "..." [--from <stage> | --to <worker>] [--check <name>] [--link <url>] [--as <delegate>] [--no-run] [--json]` */
export const reopenCommand: CliCommand = {
  register(program, context) {
    program
      .command("reopen")
      .description(
        "Open a completed or failed task again: everything from a stage on runs again as its next round; then continue it here (unless a runner runs it)",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .requiredOption("--note <text>", "why; its worker is given it")
      .addOption(oldOption("--reason <text>", "--note"))
      .option(
        "--from <stage>",
        "the stage to begin at (default: the one of the worker who made the change)",
      )
      .option("--to <worker>", "begin at the stage this worker had last")
      .option(
        "--check <name>",
        "the check that failed, when that is the reason",
      )
      .option("--link <url>", "where to read of that check")
      .option(
        "--as <delegate>",
        "reopen as a delegate the machine config gives this command for the task's factory (`delegates.<name>.commands`)",
      )
      .option("--no-run", "only open the task again")
      .option("--json", "print the result as JSON")
      .action(async (taskId: string, opts: ReopenFlags) => {
        const { reopenAction } = await import("../actions/reopen.js");
        await reopenAction(context, taskId, opts);
      });
  },
};
