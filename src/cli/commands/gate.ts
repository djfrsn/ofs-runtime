import type { NoteOptions } from "../actions/gate-note.js";
import type { CliCommand } from "../context.js";
import { oldOption } from "../old-option.js";

/**
 * `ofs gate note <gate> --note "<text>" [--as <delegate>] [--json]` and
 * `ofs gate note <gate> --clear [--as <delegate>] [--json]`: say on an open gate that you are
 * looking at it. It answers nothing (docs/cli.md).
 */
export const gateCommand: CliCommand = {
  register(program, context) {
    program
      .command("gate")
      .description("Act on one gate without answering it")
      .command("note")
      .description(
        "Say on an open gate that you are looking at it and what you are doing (it answers nothing and stops nobody from answering)",
      )
      .argument("<gate-id>", "the gate id, as ofs gates shows it")
      .option("--note <text>", "what you are doing, one line")
      .addOption(oldOption("--text <text>", "--note"))
      .option("--clear", "withdraw the note the gate carries now")
      .option(
        "--as <delegate>",
        "note as a delegate this machine declares (docs/cli.md), not as a person",
      )
      .option("--json", "print the gate as JSON")
      .action(async (gateId: string, opts: NoteOptions) => {
        const { gateNoteAction } = await import("../actions/gate-note.js");
        await gateNoteAction(context, gateId, opts);
      });
  },
};
