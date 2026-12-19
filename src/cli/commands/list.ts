import { listFactories } from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

/** `ofs list [--json]` */
export const listCommand: CliCommand = {
  register(program, context) {
    program
      .command("list")
      .description(
        "List registered factories with their running tasks and open gates",
      )
      .option("--json", "print as JSON")
      .action((opts: { json?: boolean }) =>
        withRuntime(context, (runtime) => {
          const factories = listFactories(runtime);
          if (opts.json) {
            json(context.io, factories);
            return EXIT.ok;
          }
          if (factories.length === 0)
            context.io.stdout(
              "no factory is registered; register one with: ofs register <path>\n",
            );
          for (const f of factories) {
            context.io.stdout(
              `${f.name} (${f.id})\n  path: ${f.path}\n  tasks: ${f.tasks.running} running, ${f.tasks.queued} queued, ${f.tasks.waiting_gate} waiting at a gate, ${f.tasks.waiting_retry} waiting to run a command again; open gates: ${f.openGates}\n`,
            );
          }
          return EXIT.ok;
        }),
      );
  },
};
