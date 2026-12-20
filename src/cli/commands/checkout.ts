import type { CheckoutFlags } from "../actions/checkout.js";
import type { CliCommand } from "../context.js";

/** `ofs checkout <owner/name> <dir> [--json]` */
export const checkoutCommand: CliCommand = {
  register(program, context) {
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
      .action(async (key: string, dir: string, opts: CheckoutFlags) => {
        const { checkoutAction } = await import("../actions/checkout.js");
        await checkoutAction(context, key, dir, opts);
      });
  },
};
