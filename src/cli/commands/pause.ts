import type { PauseFlags } from "../actions/pause.js";
import type { CliCommand } from "../context.js";

/** `ofs pause <task> [--note "..."] [--as <delegate>]` */
export const pauseCommand: CliCommand = {
  register(program, context) {
    program
      .command("pause")
      .description(
        "Pause a task: what runs for it now ends and is kept, and nothing more starts until ofs resume",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--note <text>", "why (kept in the log)")
      .option(
        "--as <delegate>",
        "pause as a delegate the machine config gives this command for the task's factory (`delegates.<name>.commands`)",
      )
      .action(async (taskId: string, opts: PauseFlags) => {
        const { pauseAction } = await import("../actions/pause.js");
        await pauseAction(context, taskId, "pause", opts);
      });
  },
};
