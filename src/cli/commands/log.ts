import { taskTicket } from "../../deliver/state.js";
import { renderLogJsonl, renderLogText } from "../../exec/log.js";
import { readTaskLog } from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";

/**
 * `ofs log <task> [--json]`: the task's event log (text, or JSON Lines as stored).
 *
 * The text has a header naming the task, its factory and its ticket key, so a reader who looked
 * the task up by key sees which task they got. `--json` has none: its lines are the events
 * exactly as stored, and `task.created` carries the key among them.
 */
export const logCommand: CliCommand = {
  register(program, context) {
    program
      .command("log")
      .description("Print a task's event log")
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--json", "one JSON event per line, as stored")
      .action((taskId: string, opts: { json?: boolean }) =>
        withRuntime(context, (runtime) => {
          const log = readTaskLog(runtime, taskId);
          const { events } = log;
          if (opts.json) {
            context.io.stdout(renderLogJsonl(events));
            return EXIT.ok;
          }
          const ticket = taskTicket(events);
          context.io.stdout(
            `task ${log.taskId} in ${log.factory.name}${ticket === undefined ? "" : ` (ticket ${ticket})`}\n`,
          );
          context.io.stdout(renderLogText(events));
          return EXIT.ok;
        }),
      );
  },
};
