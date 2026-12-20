import { chooseFactory } from "../../runtime/api.js";
import {
  acceptFactoryChange,
  acceptFactoryChanges,
  changeText,
} from "../../runtime/human.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { continueAfter } from "./answer.js";
import { humanTerminal, json, withRuntime } from "../shared.js";

interface AcceptFlags {
  all?: boolean;
  factory?: string;
  run: boolean;
  json?: boolean;
}

/**
 * `ofs accept <task> [--no-run] [--json]` and `ofs accept --all [--factory F] [--json]`: a task
 * whose factory's files changed since it started runs under the factory as its files are now
 * (decision 257). Human only.
 */
export const acceptCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("accept")
      .description(
        "Accept a change of a factory's files for a task, then continue it here (unless a runtime process runs it)",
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
      .option("--no-run", "only record the acceptance")
      .option("--json", "print the result as JSON")
      .action((taskId: string | undefined, opts: AcceptFlags) =>
        withRuntime(context, async (runtime) => {
          if ((taskId === undefined) === (opts.all !== true)) {
            io.stderr("error: ofs accept needs a task id or --all, not both\n");
            return EXIT.usage;
          }
          const terminal = humanTerminal(
            context,
            runtime,
            "accept a factory change",
          );
          if (taskId === undefined) {
            const factory = await chooseFactory(runtime, opts.factory);
            const accepted = await acceptFactoryChanges(
              runtime,
              factory,
              terminal,
            );
            if (opts.json) json(io, { accepted });
            else {
              io.stdout(
                `${accepted.length} task${accepted.length === 1 ? "" : "s"} of ${factory.name} now run${accepted.length === 1 ? "s" : ""} under its files as they are\n`,
              );
              for (const a of accepted)
                io.stdout(
                  `  ${a.task.id}  ${a.task.status}  ${changeText(a)}\n`,
                );
              if (accepted.length > 0)
                io.stdout(
                  "they continue on their next run (ofs resume <task>, or a runtime process)\n",
                );
            }
            return EXIT.ok;
          }
          const accepted = await acceptFactoryChange(runtime, taskId, terminal);
          if (opts.json && !opts.run) {
            json(io, { accepted });
            return EXIT.ok;
          }
          if (!opts.json)
            io.stdout(
              `task ${taskId} in ${accepted.task.factory.name} runs under the factory's files as they are now (${changeText(accepted)})\n`,
            );
          return continueAfter(
            runtime,
            io,
            taskId,
            opts.run,
            opts.json === true,
          );
        }),
      );
  },
};
