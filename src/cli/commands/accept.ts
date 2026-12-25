import type { AcceptFlags } from "../actions/accept.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs accept <task> [--as D] [--no-run] [--json]` and `ofs accept --all [--factory F] [--json]`:
 * a task whose factory's files changed since it started runs under the factory as its files are
 * now (D-own-files-1). Human only, but for a delegate the machine config declares (`--as`).
 */
export const acceptCommand: CliCommand = {
  register(program, context) {
    program
      .command("accept")
      .description(
        "Accept a change of a factory's files for a task, then continue it here (unless a runner runs it)",
      )
      .argument(
        "[task]",
        "task id, or a ticket key only one task carries (not with --all)",
      )
      .option(
        "--all",
        "every unfinished task of the factory that runs under other files",
      )
      .option(
        "--factory <factory>",
        "with --all: factory name, id or path (default: the current directory's)",
      )
      .option(
        "--as <delegate>",
        "with a task: accept as a delegate the machine config declares for this factory (`delegates.<name>.accept`)",
      )
      .option("--no-run", "only record the acceptance")
      .option("--json", "print the result as JSON")
      .action(async (taskId: string | undefined, opts: AcceptFlags) => {
        const { acceptAction } = await import("../actions/accept.js");
        await acceptAction(context, taskId, opts);
      });
  },
};
