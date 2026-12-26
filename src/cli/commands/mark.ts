import type { MarkFlags } from "../actions/mark.js";
import type { CliCommand } from "../context.js";
import { oldOption } from "../old-option.js";

/**
 * `ofs mark [<mark> <green|red> --commit <sha>] [--task <task> ...] [--link <url>]
 * [--note <text>] [--factory F] [--as <delegate>] [--json]`.
 */
export const markCommand: CliCommand = {
  register(program, context) {
    program
      .command("mark")
      .description(
        "Say that something is green or red for a commit: every task whose landed change it holds gets the mark. Without arguments, list what was said",
      )
      .argument("[mark]", "a mark of the factory's x-ofs.states")
      .argument("[result]", "green or red")
      .option("--commit <sha>", "the commit it is said of")
      .option(
        "--task <task...>",
        "only these tasks, by id or ticket key; a red mark is on no task without it",
      )
      .option("--link <url>", "where to read more, e.g. the CI run")
      .option("--note <text>", "why, in one short line")
      .addOption(oldOption("--reason <text>", "--note"))
      .option("--factory <factory>", "factory name, id or path")
      .option(
        "--as <delegate>",
        "give it as a delegate this machine declares (docs/config.md)",
      )
      .option("--json", "print as JSON")
      .action(
        async (
          mark: string | undefined,
          result: string | undefined,
          opts: MarkFlags,
        ) => {
          const { markAction } = await import("../actions/mark.js");
          await markAction(context, mark, result, opts);
        },
      );
  },
};
