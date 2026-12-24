import type { NoteFlags } from "../actions/intervene.js";
import type { CliCommand } from "../context.js";

/** `ofs note <task> "<text>" [--kind <kind>] [--as <delegate>] [--json]` */
export const noteCommand: CliCommand = {
  register(program, context) {
    program
      .command("note")
      .description(
        "Record what was done to a task from outside the factory (the task does not change)",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .argument("<text>", "what was done and why, quoted as one argument")
      .option(
        "--kind <kind>",
        "what it was: push, merge, rerun, config, worktree or note (default: note)",
      )
      .option(
        "--as <delegate>",
        "record it as a delegate this machine declares (docs/cli.md)",
      )
      .option("--json", "print the record as JSON")
      .action(async (taskId: string, text: string, opts: NoteFlags) => {
        const { noteAction } = await import("../actions/intervene.js");
        await noteAction(context, taskId, text, opts);
      });
  },
};
