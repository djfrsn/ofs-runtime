import type { SayFlags } from "../actions/say.js";
import type { CliCommand } from "../context.js";

/** `ofs say <task> [--to <worker>] [--after-turn] <words> [--as <delegate>] [--json]` */
export const sayCommand: CliCommand = {
  register(program, context) {
    program
      .command("say")
      .description(
        "Write to an agent of a running task; it gets your words in the turn it is in, or with its next prompt",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .argument("<words>", "what to tell it, quoted as one argument")
      .option(
        "--to <worker>",
        "the worker to write to (default: the one of the agent stage the task entered last)",
      )
      .option(
        "--after-turn",
        "hold the message until the worker's turn has ended, instead of sending it into the turn that runs",
      )
      .option(
        "--as <delegate>",
        "write as a delegate the machine config gives this command for the task's factory (`delegates.<name>.commands`)",
      )
      .option("--json", "print the message as JSON")
      .action(async (taskId: string, words: string, opts: SayFlags) => {
        const { sayAction } = await import("../actions/say.js");
        await sayAction(context, taskId, words, opts);
      });
  },
};
