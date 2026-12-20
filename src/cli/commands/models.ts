import type { ModelsFlags } from "../actions/models.js";
import type { CliCommand } from "../context.js";

/** `ofs models <adapter> [--json]`: the models that adapter's agent offers here. Sends no prompt. */
export const modelsCommand: CliCommand = {
  register(program, context) {
    program
      .command("models")
      .argument(
        "<adapter>",
        "harness type of the adapter, for example claude-code",
      )
      .description(
        "List the models an adapter's agent offers on this machine (opens a session, sends no prompt)",
      )
      .option("--json", "print as JSON")
      .action(async (name: string, opts: ModelsFlags) => {
        const { modelsAction } = await import("../actions/models.js");
        await modelsAction(context, name, opts);
      });
  },
};
