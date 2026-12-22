import type { GatesFlags } from "../actions/gates.js";
import type { CliCommand } from "../context.js";

/** `ofs gates [--json]`, alias `ofs inbox`: the open gates of every registered factory. */
export const gatesCommand: CliCommand = {
  register(program, context) {
    program
      .command("gates")
      .alias("inbox")
      .description("List the open gates of every registered factory")
      .option("--json", "print as JSON")
      .action(async (opts: GatesFlags) => {
        const { gatesAction } = await import("../actions/gates.js");
        await gatesAction(context, opts);
      });
  },
};
