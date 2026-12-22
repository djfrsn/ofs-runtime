import type { VerifyFlags } from "../actions/verify.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs verify <task> [--factory F] [--json]` and `ofs verify --all [--factory F] [--json]`:
 * rebuilds each task from its events and compares the result with the tables the runtime reads.
 * It opens `$OFS_HOME` read-only and changes nothing, so it is not a human-only command.
 * Exit 0 when the two agree, 1 when they differ (the code `ofs validate` uses for an invalid
 * factory), 2 on a usage error.
 */
export const verifyCommand: CliCommand = {
  register(program, context) {
    program
      .command("verify")
      .description(
        "Compare a task's state rows with the state its own events lead to (reads only)",
      )
      .argument(
        "[task]",
        "task id, or a ticket key only one task carries (not needed with --all)",
      )
      .option(
        "--all",
        "every task of the factory, or of every registered factory",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print the result as JSON")
      .action(async (taskId: string | undefined, opts: VerifyFlags) => {
        const { verifyAction } = await import("../actions/verify.js");
        await verifyAction(context, taskId, opts);
      });
  },
};
