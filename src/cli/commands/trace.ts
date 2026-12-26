import type { TraceFlags } from "../actions/trace.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs trace <task> [--json]`: who had each moment of a task, and what the runtime did in it.
 * `ofs trace --memory [--at <time>] [--json]`: the memory of the runtime's own processes.
 */
export const traceCommand: CliCommand = {
  register(program, context) {
    program
      .command("trace")
      .description(
        "Print where a task's time went as a tree: its stages, and in them the turns, checks and the runtime's own operations; with --memory, how much memory the runtime's processes hold (reads only)",
      )
      .argument("[task]", "task id, or a ticket key only one task carries")
      .option(
        "--memory",
        "the memory of the runner and the control room, and when it jumped",
      )
      .option(
        "--at <time>",
        "with --memory: what ran at a moment (an ISO date and time), or from one to another (<from>/<to>)",
      )
      .option("--json", "print everything as JSON")
      .action(async (taskId: string | undefined, opts: TraceFlags) => {
        const { traceAction } = await import("../actions/trace.js");
        await traceAction(context, taskId, opts);
      });
  },
};
