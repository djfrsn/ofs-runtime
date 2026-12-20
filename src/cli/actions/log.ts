/** The work of `ofs log`; `src/cli/commands/log.ts` declares the command. */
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
    const { events } = readTaskLog(runtime, taskId);
    context.io.stdout(
      opts.json ? renderLogJsonl(events) : renderLogText(events),
    );
    return EXIT.ok;
  });
}
