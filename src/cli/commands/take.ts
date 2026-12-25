import type { TakeFlags } from "../actions/intervene.js";
import type { CliCommand } from "../context.js";

/** `ofs take`: the old spelling of `ofs note <task> --kind take` (docs/removed.md), not in the help. */
export const takeCommand: CliCommand = {
  register(program, context) {
    program
      .command("take", { hidden: true })
      .description("Old spelling of ofs note <task> --kind take")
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
