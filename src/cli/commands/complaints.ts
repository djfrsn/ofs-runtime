import type { Command } from "commander";
import type { ComplaintsFlags } from "../actions/complaints.js";
import type { CliCommand } from "../context.js";

const GROUP = "the group's id, as ofs complaints shows it";

/**
 * `ofs complaints [<group>] [--factory F] [--json]`,
 * `ofs complaints dismiss <group> [--reason "..."]`, `ofs complaints take-out <complaint>`,
 * `ofs complaints fix <group>`.
 */
export const complaintsCommand: CliCommand = {
  register(program, context) {
    const complaints = program
      .command("complaints")
      .description(
        "List what agents said slowed them down, similar complaints as one group, or show one group (reads only)",
      )
      .argument("[group]", GROUP)
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print as JSON")
      .action(async (group: string | undefined, opts: ComplaintsFlags) => {
        const { complaintsAction } = await import("../actions/complaints.js");
        await complaintsAction(context, group, opts);
      });

    // `complaints` has --factory and --json too and takes them wherever they stand, so both are read.
    complaints
      .command("dismiss")
      .description(
        "Put a group away until a new complaint of it comes in (a person runs it)",
      )
      .argument("<group>", GROUP)
      .option("--reason <text>", "why, for the record")
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print as JSON")
      .action(async (group: string, _own: unknown, command: Command) => {
        const { dismissComplaintsAction } = await import(
          "../actions/complaints-decide.js"
        );
        await dismissComplaintsAction(
          context,
          group,
          command.optsWithGlobals<ComplaintsFlags & { reason?: string }>(),
        );
      });

    complaints
      .command("take-out")
      .description(
        "Take one complaint out of its group, into one of its own (a person runs it)",
      )
      .argument("<complaint>", "its id, as ofs complaints <group> shows it")
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print as JSON")
      .action(async (complaint: string, _own: unknown, command: Command) => {
        const { takeOutAction } = await import(
          "../actions/complaints-decide.js"
        );
        await takeOutAction(
          context,
          complaint,
          command.optsWithGlobals<ComplaintsFlags>(),
        );
      });

    complaints
      .command("fix")
      .description(
        "Start one task that fixes a group (a person runs it); none while a fix of it is running",
      )
      .argument("<group>", GROUP)
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print as JSON")
      .action(async (group: string, _own: unknown, command: Command) => {
        const { fixComplaintsAction } = await import(
          "../actions/complaints-decide.js"
        );
        await fixComplaintsAction(
          context,
          group,
          command.optsWithGlobals<ComplaintsFlags>(),
        );
      });
  },
};
