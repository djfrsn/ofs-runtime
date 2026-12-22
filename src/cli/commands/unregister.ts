import type { CliCommand } from "../context.js";

/** `ofs unregister <factory>` */
export const unregisterCommand: CliCommand = {
  register(program, context) {
    program
      .command("unregister")
      .description(
        "Remove a factory from this machine (its tasks and state are kept)",
      )
      .argument("<factory>", "factory name, id or path")
      .action(async (selector: string) => {
        const { unregisterAction } = await import("../actions/unregister.js");
        await unregisterAction(context, selector);
      });
  },
};
