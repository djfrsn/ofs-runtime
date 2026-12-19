import { validateFactory } from "../../load/index.js";
import { countBySeverity, sortDiagnostics } from "../../load/diagnostics.js";
import { validateOnMachine } from "../../review/machine.js";
import type { SourceOptions } from "../../resolve/sources/index.js";
import type { CliCommand } from "../context.js";
import { formatDiagnostic, formatSummary } from "../format.js";
import { type SourceFlags, sourceOptions, withSourceFlags } from "./resolve.js";

/** `ofs validate <dir> [--json] [--source ...] [--refresh] [--offline]`: exit 0 only for a valid factory. */
export const validateCommand: CliCommand = {
  register(program, { io, setExitCode, options: cli }) {
    withSourceFlags(
      program
        .command("validate")
        .description(
          "Validate a factory directory against OFS v0.2.0 and the x-ofs extension",
        )
        .argument("<dir>", "factory root (the directory holding factory.yaml)")
        .option("--json", "print diagnostics as JSON"),
    ).action(async (dir: string, opts: SourceFlags & { json?: boolean }) => {
      let options: SourceOptions;
      try {
        options = sourceOptions(opts, cli.env ?? process.env);
      } catch (err) {
        io.stderr(`${err instanceof Error ? err.message : String(err)}\n`);
        setExitCode(2);
        return;
      }
      const result = await validateFactory(dir, options);
      // What the machine decides: roles (`x-role`) must be mapped in this machine's config, when
      // it has one (docs/review.md), and a worker on an adapter that never asks for permission is
      // warned about (docs/harness.md).
      const diagnostics = result.effective
        ? sortDiagnostics([
            ...result.diagnostics,
            ...validateOnMachine(result.effective, cli.env ?? process.env),
          ])
        : result.diagnostics;
      const { errors, warnings } = countBySeverity(diagnostics);
      if (opts.json) {
        // Diagnostics only: never machine paths.
        io.stdout(
          JSON.stringify(
            { valid: errors === 0, errors, warnings, diagnostics },
            null,
            2,
          ) + "\n",
        );
      } else {
        for (const d of diagnostics) io.stdout(formatDiagnostic(d) + "\n");
        io.stdout(formatSummary(diagnostics) + "\n");
      }
      setExitCode(errors === 0 ? 0 : 1);
    });
  },
};
