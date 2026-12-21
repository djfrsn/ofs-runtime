/**
 * The work of `ofs log`; `src/cli/commands/log.ts` declares the command.
 *
 * The text has a header naming the task, its factory and its ticket key, so a reader who looked
 * the task up by key sees which task they got. `--json` has none: its lines are the events
 * exactly as stored, and `task.created` carries the key among them.
 */
import { taskTicket } from "../../deliver/state.js";
import { renderLogJsonl, renderLogText } from "../../exec/log.js";
import { readTaskLog } from "../../runtime/api.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";

export interface LogFlags {
  json?: boolean;
}

export function logAction(
  context: CliContext,
  taskId: string,
  opts: LogFlags,
): Promise<void> {
  return withRuntime(context, (runtime) => {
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
  });
}
