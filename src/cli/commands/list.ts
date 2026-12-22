import type { ListFlags } from "../actions/list.js";
import type { CliCommand } from "../context.js";

/** `ofs list [--json]` */
export const listCommand: CliCommand = {
  register(program, context) {
    program
      .command("list")
      .description(
        "List registered factories with their running tasks and open gates",
      )
      .option("--json", "print as JSON")
      .action(async (opts: ListFlags) => {
        const { listAction } = await import("../actions/list.js");
        await listAction(context, opts);
      });
  },
};
