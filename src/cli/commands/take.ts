import type { TakeFlags } from "../actions/intervene.js";
import type { CliCommand } from "../context.js";

/** `ofs take <task> --branch <name> [--commit <sha>] [--text "<why>"] [--as <delegate>] [--json]` */
export const takeCommand: CliCommand = {
  register(program, context) {
    program
      .command("take")
      .description(
        "Record that a task's work was taken to another branch by hand (it makes no branch and moves nothing)",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .requiredOption("--branch <name>", "the branch the work was taken to")
      .option(
        "--commit <sha>",
        "the commit that was taken, full or abbreviated (default: the last one of the task's branch)",
      )
      .option("--text <why>", "what was done and why")
      .option(
        "--as <delegate>",
        "record it as a delegate this machine declares (docs/cli.md)",
      )
      .option("--json", "print the record as JSON")
      .action(async (taskId: string, opts: TakeFlags) => {
        const { takeAction } = await import("../actions/intervene.js");
        await takeAction(context, taskId, opts);
      });
  },
};
