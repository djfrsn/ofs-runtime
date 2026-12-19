import { runStartLoop } from "../../runtime/start.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";

/** `ofs start [--drain]`: the runtime process for every registered factory. */
export const startCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("start")
      .description(
        "Run queued, answered and interrupted tasks of every registered factory, within the parallel limit",
      )
      .option("--drain", "exit when nothing is runnable")
      .action((opts: { drain?: boolean }) =>
        withRuntime(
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
                `runtime started: ${config.factories.length} factor${config.factories.length === 1 ? "y" : "ies"}, up to ${config.limits.parallelRuns} tasks at a time${opts.drain ? " (drain)" : ""}\n`,
              );
              const result = await runStartLoop(runtime, {
                drain: opts.drain === true,
                log: (line) => io.stdout(`${line}\n`),
                signal: controller.signal,
              });
              io.stdout(
                `runtime stopped: ${result.runs} run${result.runs === 1 ? "" : "s"}, ${result.errors} with errors\n`,
              );
              return result.errors > 0 ? EXIT.failed : EXIT.ok;
            } finally {
              process.off("SIGTERM", stop);
              process.off("SIGINT", stop);
            }
          },
          { handleSignals: false },
        ),
      );
  },
};
