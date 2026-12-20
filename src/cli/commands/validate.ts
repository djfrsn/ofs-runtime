import type { SourceFlags } from "../actions/resolve.js";
import type { CliCommand } from "../context.js";
import { withSourceFlags } from "./resolve.js";

/** `ofs validate <dir> [--json] [--source ...] [--refresh] [--offline]`: exit 0 only for a valid factory. */
export const validateCommand: CliCommand = {
  register(program, context) {
    withSourceFlags(
      program
        .command("validate")
        .description(
          "Validate a factory directory against OFS v0.2.0 and the x-ofs extension",
        )
        .argument("<dir>", "factory root (the directory holding factory.yaml)")
        .option("--json", "print diagnostics as JSON"),
    ).action(async (dir: string, opts: SourceFlags & { json?: boolean }) => {
      const { validateAction } = await import("../actions/validate.js");
      await validateAction(context, dir, opts);
    });
  },
};
