/** The work of `ofs unregister`; `src/cli/commands/unregister.ts` declares the command. */
import { unregisterFactory } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";

export async function unregisterAction(
  context: CliContext,
  selector: string,
): Promise<void> {
  const { io, setExitCode, options } = context;
  try {
    const env = options.env ?? process.env;
    // Only a person unregisters a factory whose state holds tasks (D-reregister-1).
    const f = await unregisterFactory(selector, env, async (factory) => {
      const { humanTerminal } = await import("../human-terminal.js");
      humanTerminal(
        context,
        { env },
        `unregister factory ${factory.name} (${factory.id}), whose state holds tasks`,
      );
    });
    io.stdout(
      `unregistered ${f.name} (${f.id}); its state stays in the runtime home under factories/${f.id}\n`,
    );
    setExitCode(EXIT.ok);
  } catch (error) {
    const { reportError } = await import("../report-error.js");
    setExitCode(reportError(io, error));
  }
}
