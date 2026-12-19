import { listOpenGates } from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { formatGate, json, withRuntime } from "../shared.js";

/** `ofs inbox [--json]`: the open gates of every registered factory. */
export const inboxCommand: CliCommand = {
  register(program, context) {
    program
      .command("inbox")
      .description("List the open gates of every registered factory")
      .option("--json", "print as JSON")
      .action((opts: { json?: boolean }) =>
        withRuntime(context, (runtime) => {
          const gates = listOpenGates(runtime);
          if (opts.json) json(context.io, gates);
          else if (gates.length === 0) context.io.stdout("no open gates\n");
          else
            for (const gate of gates)
              context.io.stdout(formatGate(gate, { presented: false }));
          return EXIT.ok;
        }),
      );
  },
};
