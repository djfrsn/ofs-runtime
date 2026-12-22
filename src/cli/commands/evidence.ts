import type { EvidenceFlags } from "../actions/evidence.js";
import type { CliCommand } from "../context.js";

/** `ofs evidence <task> [--out <file>] [--no-open] [--json]`: the task's evidence sheet. */
export const evidenceCommand: CliCommand = {
  register(program, context) {
    program
      .command("evidence")
      .description(
        "Write a task's evidence sheet (one self-contained HTML file, from the event log) and open it",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option(
        "--out <file>",
        "where to write the sheet (default: evidence/<task>.html in the factory state folder)",
      )
      .option("--no-open", "do not open the sheet")
      .option("--json", "print the summary and the path as JSON")
      .action(async (taskId: string, opts: EvidenceFlags) => {
        const { evidenceAction } = await import("../actions/evidence.js");
        await evidenceAction(context, taskId, opts);
      });
  },
};
