import type { CorrectModelsFlags } from "../actions/correct-models.js";
import type { CliCommand } from "../context.js";
import { oldSpelling } from "../old-spelling.js";

/** `ofs correct-models`: the old spelling of `scripts/correct-models.mjs` (docs/removed.md), not in the help. */
export const correctModelsCommand: CliCommand = {
  register(program, context) {
    program
      .command("correct-models", { hidden: true })
      .description("Old spelling of node scripts/correct-models.mjs")
      .argument(
        "<file>",
        "one line for each agent session: session id, model, where that is known from",
      )
      .option("--add", "add the corrections to the log")
      .option("--factory <factory>", "factory name, id or path")
      .option("--json", "print the result as JSON")
      .action(async (file: string, opts: CorrectModelsFlags) => {
        const { correctModelsAction, SCRIPT } = await import(
          "../actions/correct-models.js"
        );
        oldSpelling(
          context.io,
          "ofs correct-models",
          `${SCRIPT} <file>`,
          "in a checkout of the ofs-runtime repository, after `npm run build`: an installed ofs does not have the script",
        );
        await correctModelsAction(context, file, opts);
      });
  },
};
