/** The work of `ofs list`; `src/cli/commands/list.ts` declares the command. */
import { sourceSettingText } from "../../registry/config.js";
import { listFactories } from "../../runtime/read.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

export interface ListFlags {
  json?: boolean;
}

export function listAction(
  context: CliContext,
  opts: ListFlags,
): Promise<void> {
  return withRuntime(context, (runtime) => {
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
        `${f.name} (${f.id})\n  path: ${f.path}\n  source: ${sourceSettingText(f.source)}\n  tasks: ${f.tasks.running} running, ${f.tasks.queued} queued, ${f.tasks.waiting_gate} waiting at a gate, ${f.tasks.waiting_retry} waiting to run a command again or for a usage limit; open gates: ${f.openGates}\n`,
      );
    }
    return EXIT.ok;
  });
}
