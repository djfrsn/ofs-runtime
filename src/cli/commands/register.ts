import type { RegisterFlags } from "../actions/register.js";
import type { CliCommand } from "../context.js";

function collect(value: string, previous: string[]): string[] {
  return [...previous, value];
}

/** `ofs register <path> [--checkout owner/name=<dir> ...] [--json]` */
export const registerCommand: CliCommand = {
  register(program, context) {
    program
      .command("register")
      .description("Validate a factory and register it on this machine")
      .argument("<path>", "factory root (the directory holding factory.yaml)")
      .option(
        "--checkout <owner/name=dir>",
        "map a repository of the factory to a local checkout (repeatable)",
        collect,
        [],
      )
      .option("--json", "print the result as JSON")
      .action(async (path: string, opts: RegisterFlags) => {
        const { registerAction } = await import("../actions/register.js");
        await registerAction(context, path, opts);
      });
  },
};
