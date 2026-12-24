import type { CorrectModelsFlags } from "../actions/correct-models.js";
import type { CliCommand } from "../context.js";

/** `ofs correct-models <file> [--add] [--factory <factory>] [--json]` */
export const correctModelsCommand: CliCommand = {
  register(program, context) {
    program
      .command("correct-models")
      .description(
        "Say which model version past turns ran on, from a file; shows what would change until --add",
      )
      .argument(
        "<file>",
        "one line for each agent session: session id, model, where that is known from",
      )
      .option("--add", "add the corrections to the log")
      .option("--factory <factory>", "factory name, id or path")
      .option("--json", "print the result as JSON")
      .action(async (file: string, opts: CorrectModelsFlags) => {
        const { correctModelsAction } = await import(
          "../actions/correct-models.js"
        );
        await correctModelsAction(context, file, opts);
      });
  },
};
