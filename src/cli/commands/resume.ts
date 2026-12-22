import type { ResumeFlags } from "../actions/resume.js";
import type { CliCommand } from "../context.js";

/** `ofs resume <task> [--json]`: continue a queued, answered or interrupted task here. */
export const resumeCommand: CliCommand = {
  register(program, context) {
    program
      .command("resume")
      .description(
        "Continue a task here: queued, after a gate answer, or left running by a process that stopped",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--json", "print the result as JSON")
      .action(async (taskId: string, opts: ResumeFlags) => {
        const { resumeAction } = await import("../actions/resume.js");
        await resumeAction(context, taskId, opts);
      });
  },
};
