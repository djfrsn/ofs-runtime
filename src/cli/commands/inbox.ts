import type { InboxFlags } from "../actions/inbox.js";
import type { CliCommand } from "../context.js";

/** `ofs inbox [--json]`: the open gates of every registered factory. */
export const inboxCommand: CliCommand = {
  register(program, context) {
    program
      .command("inbox")
      .description("List the open gates of every registered factory")
      .option("--json", "print as JSON")
      .action(async (opts: InboxFlags) => {
        const { inboxAction } = await import("../actions/inbox.js");
        await inboxAction(context, opts);
      });
  },
};
