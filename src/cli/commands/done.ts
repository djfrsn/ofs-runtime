import type { DoneFlags } from "../actions/done.js";
import type { CliCommand } from "../context.js";

/** `ofs done [<version>] [--wrong <task>=<text> ...] [--factory F] [--as <delegate>] [--json]`. */
export const doneCommand: CliCommand = {
  register(program, context) {
    program
      .command("done")
      .description(
        "Mark a released version done: its tasks get the mark a person gives, and each task named with --wrong is opened again. Without a version, list what waits and what to try",
      )
      .argument("[version]", "the version, by its name or its commit")
      .option(
        "--wrong <task=text...>",
        "what is wrong with a task, by id or ticket key; its worker is given the text",
      )
      .option("--factory <factory>", "factory name, id or path")
      .option(
        "--as <delegate>",
        "say it as a delegate the machine config gives `mark` for the factory, and `reopen` with --wrong (`delegates.<name>.commands`)",
      )
      .option("--json", "print as JSON")
      .action(async (version: string | undefined, opts: DoneFlags) => {
        const { doneAction } = await import("../actions/done.js");
        await doneAction(context, version, opts);
      });
  },
};
