import type { NoteFlags } from "../actions/intervene.js";
import type { CliCommand } from "../context.js";

/** `ofs note <task> ["<text>"] [--kind <kind>] [--branch <name>] [--commit <sha>] [--as <delegate>] [--json]` */
export const noteCommand: CliCommand = {
  register(program, context) {
    program
      .command("note")
      .description(
        "Record what was done to a task from outside the factory (the task does not change)",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .argument(
        "[text]",
        "what was done and why, quoted as one argument (a take needs none)",
      )
      .option(
        "--kind <kind>",
        "what it was: push, merge, rerun, config, worktree, take (its work was taken to another branch by hand) or note (default: note)",
      )
      .option("--branch <name>", "of a take: the branch the work was taken to")
      .option(
        "--commit <sha>",
        "of a take: the commit that was taken, full or abbreviated (default: the last one of the task's branch)",
      )
      .option(
        "--as <delegate>",
        "record it as a delegate this machine declares (docs/cli.md)",
      )
      .option("--json", "print the record as JSON")
      .action(
        async (taskId: string, text: string | undefined, opts: NoteFlags) => {
          const { noteAction } = await import("../actions/intervene.js");
          await noteAction(context, taskId, text, opts);
        },
      );
  },
};
