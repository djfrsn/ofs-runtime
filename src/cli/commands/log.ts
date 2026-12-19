import { renderLogJsonl, renderLogText } from "../../exec/log.js";
import { readTaskLog } from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";

/** `ofs log <task> [--json]`: the task's event log (text, or JSON Lines as stored). */
export const logCommand: CliCommand = {
  register(program, context) {
    program
      .command("log")
      .description("Print a task's event log")
      .argument("<task>", "task id")
      .option("--json", "one JSON event per line, as stored")
      .action((taskId: string, opts: { json?: boolean }) =>
        withRuntime(context, (runtime) => {
          const { events } = readTaskLog(runtime, taskId);
          context.io.stdout(
            opts.json ? renderLogJsonl(events) : renderLogText(events),
          );
          return EXIT.ok;
        }),
      );
  },
};
