import { resolve } from "node:path";
import { mapCheckout } from "../../registry/registry.js";
import type { CliCommand } from "../context.js";
import { EXIT, reportError } from "../exit.js";

/** `ofs checkout <owner/name> <dir>` */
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
      .action(async (key: string, dir: string) => {
        try {
          const result = await mapCheckout(
            key,
            resolve(options.cwd ?? process.cwd(), dir),
            options.env ?? process.env,
          );
          io.stdout(`${result.key} -> ${result.path}\n`);
          for (const w of result.warnings) io.stdout(`  warning: ${w}\n`);
          setExitCode(EXIT.ok);
        } catch (error) {
          setExitCode(reportError(io, error));
        }
      });
  },
};
