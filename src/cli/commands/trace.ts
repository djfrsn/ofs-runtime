import type { TraceFlags } from "../actions/trace.js";
import type { CliCommand } from "../context.js";

/** `ofs trace <task> [--json]`: who had each moment of a task, and what the runtime did in it. */
export const traceCommand: CliCommand = {
  register(program, context) {
    program
      .command("trace")
      .description(
        "Print where a task's time went as a tree: its stages, and in them the turns, checks and the runtime's own operations (reads only)",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--json", "print everything as JSON")
      .action(async (taskId: string, opts: TraceFlags) => {
        const { traceAction } = await import("../actions/trace.js");
        await traceAction(context, taskId, opts);
      });
  },
};
