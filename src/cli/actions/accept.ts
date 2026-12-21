/** The work of `ofs accept`; `src/cli/commands/accept.ts` declares the command. */
import { chooseFactory } from "../../runtime/api.js";
import {
  acceptFactoryChange,
  acceptFactoryChanges,
  changeText,
} from "../../runtime/human.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { continueAfter } from "./answer.js";
import { humanTerminal } from "../human-terminal.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface AcceptFlags {
  all?: boolean;
  factory?: string;
  run: boolean;
  json?: boolean;
}

export function acceptAction(
  context: CliContext,
  taskId: string | undefined,
  opts: AcceptFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    if ((taskId === undefined) === (opts.all !== true)) {
      io.stderr("error: ofs accept needs a task id or --all, not both\n");
      return EXIT.usage;
    }
    // `--factory` belongs to `--all`: with a task it would name a factory the task need not be
    // of, and a ticket key would then be looked up in two places at once (decision D-key-2).
    if (taskId !== undefined && opts.factory !== undefined) {
      io.stderr(
        "error: ofs accept takes --factory only with --all; a task is named by its id, or by a ticket key of the factory the current directory chooses\n",
      );
      return EXIT.usage;
    }
    const terminal = humanTerminal(context, runtime, "accept a factory change");
    if (taskId === undefined) {
      const factory = await chooseFactory(runtime, opts.factory);
      const accepted = await acceptFactoryChanges(runtime, factory, terminal);
      if (opts.json) json(io, { accepted });
      else {
        io.stdout(
          `${accepted.length} task${accepted.length === 1 ? "" : "s"} of ${factory.name} now run${accepted.length === 1 ? "s" : ""} under its files as they are\n`,
        );
        for (const a of accepted)
          io.stdout(
            `  ${a.task.id}${a.task.ticket === undefined ? "" : ` (ticket ${a.task.ticket})`}  ${a.task.status}  ${changeText(a)}\n`,
          );
        if (accepted.length > 0)
          io.stdout(
            "they continue on their next run (ofs resume <task>, or a runtime process)\n",
          );
      }
      return EXIT.ok;
    }
    // A task id, or a ticket key of the factory the current directory chooses (D-key-2).
    const named = await taskIdOf(runtime, taskId, runtime);
    const accepted = await acceptFactoryChange(runtime, named, terminal);
    if (opts.json && !opts.run) {
      json(io, { accepted });
      return EXIT.ok;
    }
    // The task's own id, with its key beside it, also when a person named it by that key.
    const id = accepted.task.id;
    if (!opts.json)
      io.stdout(
        `${taskName(id, accepted.task.ticket)} in ${accepted.task.factory.name} runs under the factory's files as they are now (${changeText(accepted)})\n`,
      );
    return continueAfter(runtime, io, accepted.task, {
      run: opts.run,
      json: opts.json === true,
    });
  });
}
