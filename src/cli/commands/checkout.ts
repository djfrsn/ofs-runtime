import { resolve } from "node:path";
import { mapCheckout } from "../../registry/registry.js";
import type { CliCommand } from "../context.js";
import { EXIT, reportError } from "../exit.js";
import { json } from "../shared.js";

/** `ofs checkout <owner/name> <dir> [--json]` */
export const checkoutCommand: CliCommand = {
  register(program, { io, setExitCode, options }) {
    program
      .command("checkout")
      .description(
        "Map a repository (owner/name, or forge:owner/name) to its checkout on this machine",
      )
      .argument(
        "<repository>",
        "owner/name, or forge:owner/name when the name exists on several forges",
      )
      .argument("<dir>", "a git work tree of that repository")
      .option("--json", "print the result as JSON")
      .action(async (key: string, dir: string, opts: { json?: boolean }) => {
        try {
          const result = await mapCheckout(
            key,
            resolve(options.cwd ?? process.cwd(), dir),
            { env: options.env ?? process.env },
          );
          if (opts.json) {
            json(io, result);
          } else {
            io.stdout(`${result.key} -> ${result.path}\n`);
            for (const w of result.warnings) io.stdout(`  warning: ${w}\n`);
          }
          setExitCode(EXIT.ok);
        } catch (error) {
          setExitCode(reportError(io, error));
        }
      });
  },
};
