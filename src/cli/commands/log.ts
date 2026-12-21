import type { LogFlags } from "../actions/log.js";
import type { CliCommand } from "../context.js";

/** `ofs log <task> [--json]`: the task's event log (text, or JSON Lines as stored). */
export const logCommand: CliCommand = {
  register(program, context) {
    program
      .command("log")
      .description("Print a task's event log")
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--json", "one JSON event per line, as stored")
      .action(async (taskId: string, opts: LogFlags) => {
        const { logAction } = await import("../actions/log.js");
        await logAction(context, taskId, opts);
      });
  },
};
