import { unregisterFactory } from "../../registry/registry.js";
import type { CliCommand } from "../context.js";
import { EXIT, reportError } from "../exit.js";

/** `ofs unregister <factory>` */
export const unregisterCommand: CliCommand = {
  register(program, { io, setExitCode, options }) {
    program
      .command("unregister")
      .description(
        "Remove a factory from this machine (its tasks and state are kept)",
      )
      .argument("<factory>", "factory name, id or path")
      .action((selector: string) => {
        try {
          const f = unregisterFactory(selector, options.env ?? process.env);
          io.stdout(
            `unregistered ${f.name} (${f.id}); its state stays in the runtime home under factories/${f.id}\n`,
          );
          setExitCode(EXIT.ok);
        } catch (error) {
          setExitCode(reportError(io, error));
        }
      });
  },
};
