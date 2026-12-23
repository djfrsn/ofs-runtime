/** The work of `ofs start`; `src/cli/commands/start.ts` declares the command. */
import { runStartLoop } from "../../runtime/start.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";

export interface StartFlags {
  drain?: boolean;
}

export function startAction(
  context: CliContext,
  opts: StartFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(
    context,
    async (runtime) => {
      const controller = new AbortController();
      const stop = () => {
        io.stdout(
          "stopping: waiting for running steps to finish (press Ctrl-C again to quit at once)\n",
        );
        controller.abort();
      };
      process.once("SIGTERM", stop);
      process.once("SIGINT", stop);
      try {
        const config = runtime.config();
        io.stdout(
          `runner started: ${config.factories.length} factor${config.factories.length === 1 ? "y" : "ies"}, up to ${config.limits.parallelRuns} tasks at a time${opts.drain ? " (drain)" : ""}\n`,
        );
        const { pluginLimits: limits, deliveryRule: rule } = context.options;
        const { DeliveryPump } = await import("../../plugins/pump.js");
        const env = context.options.env ?? process.env;
        const result = await runStartLoop(runtime, {
          deliveries: (log, wake) =>
            new DeliveryPump({ env, log, wake, limits, rule }),
          drain: opts.drain === true,
          log: (line) => io.stdout(`${line}\n`),
          signal: controller.signal,
        });
        io.stdout(
          `runner stopped: ${result.runs} run${result.runs === 1 ? "" : "s"}, ${result.errors} with errors\n`,
        );
        // As a second Ctrl-C: what is left behind must not keep the process alive.
        if (result.quit) process.exit(130);
        return result.errors > 0 ? EXIT.failed : EXIT.ok;
      } finally {
        process.off("SIGTERM", stop);
        process.off("SIGINT", stop);
      }
    },
    { handleSignals: false },
  );
}
