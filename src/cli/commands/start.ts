import type { StartFlags } from "../actions/start.js";
import type { CliCommand } from "../context.js";

/** `ofs start [--drain]`: the runtime process for every registered factory. */
export const startCommand: CliCommand = {
  register(program, context) {
    program
      .command("start")
      .description(
        "Run queued, answered and interrupted tasks of every registered factory, within the parallel limit",
      )
      .option("--drain", "exit when nothing is runnable")
      .action(async (opts: StartFlags) => {
        const { startAction } = await import("../actions/start.js");
        await startAction(context, opts);
      });
  },
};
