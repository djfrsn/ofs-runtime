import type { DocumentFlags } from "../actions/document.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs document <task> <name> [--version n] [--out <file>]`: one document of a task, as it was
 * attached. It reads the event log and the factory's blobs and writes nothing to either, so it
 * is not a human-only command (docs/cli.md).
 */
export const documentCommand: CliCommand = {
  register(program, context) {
    program
      .command("document")
      .description(
        "Write one document attached to a task to standard output, or to a file",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .argument(
        "<name>",
        "the document's name in the task (ofs show lists them)",
      )
      .option(
        "--version <n>",
        "which version to write (default: the newest one)",
      )
      .option(
        "--out <file>",
        "write it to this file instead of standard output",
      )
      .action(async (taskId: string, name: string, opts: DocumentFlags) => {
        const { documentAction } = await import("../actions/document.js");
        await documentAction(context, taskId, name, opts);
      });
  },
};
