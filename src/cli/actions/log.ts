/**
 * The work of `ofs log`; `src/cli/commands/log.ts` declares the command.
 *
 * The text has a header with the task's id and name, its factory and its ticket key, so a reader
 * who looked the task up by key sees which task they got. `--json` has none: its lines are the
 * events exactly as stored, and `task.created` carries the name and the key among them.
 */
import { taskLabels } from "../../deliver/state.js";
import { renderLogJsonl, renderLogText } from "../../exec/log.js";
import { readTaskLog } from "../../runtime/read.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface LogFlags {
  json?: boolean;
}

export function logAction(
  context: CliContext,
  taskId: string,
  opts: LogFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const log = readTaskLog(runtime, await taskIdOf(runtime, taskId, runtime));
    const { events } = log;
    if (opts.json) {
      context.io.stdout(renderLogJsonl(events));
      return EXIT.ok;
    }
    const { ticket, name } = taskLabels(events);
    const created = events.find((e) => e.type === "task.created");
    const trigger =
      created?.type === "task.created" ? created.payload.trigger : undefined;
    context.io.stdout(
      `task ${log.taskId}${name === undefined ? "" : ` "${name}"`} in ${log.factory.name}${ticket === undefined ? "" : ` (ticket ${ticket})`}${trigger === undefined ? "" : ` (started by automation ${trigger.automation}, item ${JSON.stringify(trigger.key)})`}\n`,
    );
    context.io.stdout(renderLogText(events));
    return EXIT.ok;
  });
}
