import type { MeetsFlags } from "../actions/meets.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs meets [commit] [--factory F] [--json]`: which open tasks of a factory would conflict with
 * each other, or with a branch or commit once that has landed.
 */
export const meetsCommand: CliCommand = {
  register(program, context) {
    program
      .command("meets")
      .description(
        "Say which open tasks would conflict, by merging them without touching their workspaces",
      )
      .argument(
        "[commit]",
        "a branch or commit: say which open tasks conflict once it has landed",
      )
      .option("--factory <factory>", "factory name, id or path")
      .option("--json", "print as JSON")
      .action(async (commit: string | undefined, opts: MeetsFlags) => {
        const { meetsAction } = await import("../actions/meets.js");
        await meetsAction(context, commit, opts);
      });
  },
};
