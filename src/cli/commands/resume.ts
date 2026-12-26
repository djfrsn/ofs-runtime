import type { ResumeFlags } from "../actions/resume.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs resume <task> [--note "..."] [--as <delegate>] [--json]`: let a paused or stopped task go on,
 * or continue a queued, answered or interrupted task here.
 */
export const resumeCommand: CliCommand = {
  register(program, context) {
    program
      .command("resume")
      .description(
        "Let a paused or stopped task go on; or continue a task here: queued, after a gate answer, or left running by a process that stopped",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--note <text>", "with a paused task: a note for the log")
      .option(
        "--as <delegate>",
        "with a paused task: resume it as a delegate the machine config gives this command for the task's factory (`delegates.<name>.commands`)",
      )
      .option("--json", "print the result as JSON")
      .action(async (taskId: string, opts: ResumeFlags) => {
        const { resumeAction } = await import("../actions/resume.js");
        await resumeAction(context, taskId, opts);
      });
  },
};
