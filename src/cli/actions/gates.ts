/** The work of `ofs gates` (alias `ofs inbox`); `src/cli/commands/gates.ts` declares the command. */
import { listOpenGates } from "../../runtime/read.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { formatGate, json, withRuntime } from "../shared.js";

export interface GatesFlags {
  json?: boolean;
}

export function gatesAction(
  context: CliContext,
  opts: GatesFlags,
): Promise<void> {
  return withRuntime(context, (runtime) => {
    const gates = listOpenGates(runtime);
    if (opts.json) json(context.io, gates);
    else if (gates.length === 0) context.io.stdout("no open gates\n");
    else
      for (const gate of gates)
        context.io.stdout(formatGate(gate, { presented: false }));
    return EXIT.ok;
  });
}
