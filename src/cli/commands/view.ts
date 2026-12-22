import type { CliCommand } from "../context.js";

/**
 * `ofs view check <file> [--json]`: whether a file is a view the control room draws. It reads the
 * file and nothing else (docs/cli.md).
 */
export const viewCommand: CliCommand = {
  register(program, context) {
    program
      .command("view")
      .description("Work on a plugin's view for the control room")
      .command("check")
      .description(
        "Check a view file against the schema and the limits of a view",
      )
      .argument("<file>", "the view, as JSON (<name>.view.json)")
      .option("--json", "print the result as JSON")
      .action(async (file: string, opts: { json?: boolean }) => {
        const { viewCheckAction } = await import("../actions/view-check.js");
        viewCheckAction(context, file, opts);
      });
  },
};
