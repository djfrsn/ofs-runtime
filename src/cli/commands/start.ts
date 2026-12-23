import type { StartFlags } from "../actions/start.js";
import type { StopFlags } from "../actions/stop.js";
import type { TriggersFlags } from "../actions/triggers.js";
import type { CliCommand } from "../context.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";
import type { Command } from "commander";

/** The options of `--serve`, the same for `ofs start` and `ofs restart`. */
function serveOptions(command: Command): Command {
  return command
    .option(
      "--serve",
      "also serve the new control room on 127.0.0.1, in a process this one supervises",
    )
    .option(
      "--port <n>",
      `with --serve: the port (default ${DEFAULT_UI_PORT}; 0 picks a free one)`,
    )
    .option(
      "--host <address>",
      "with --serve: the one address or host name other machines reach it by; refused unless OFS_ACCESS_TOKEN_SHA256 is set",
    )
    .option(
      "--read-only",
      "with --serve: the control room changes nothing; its acting routes are off",
    );
}

/** `ofs start [--drain]`: the runtime process for every registered factory. */
export const startCommand: CliCommand = {
  register(program, context) {
    serveOptions(
      program
        .command("start")
        .description(
          "Run queued, answered and interrupted tasks of every registered factory, within the parallel limit",
        )
        .option("--drain", "exit when nothing is runnable"),
    ).action(async (opts: StartFlags) => {
      const { startAction } = await import("../actions/start.js");
      await startAction(context, opts);
    });
  },
};

/** `ofs stop [--now]`: asks the runtime process of this `$OFS_HOME` to stop, and waits for it. */
export const stopCommand: CliCommand = {
  register(program, context) {
    program
      .command("stop")
      .description(
        "Stop the runner (ofs start) after its running steps, and wait until it has exited",
      )
      .option(
        "--now",
        "quit at once: the running steps are stopped and run again at the next start",
      )
      .action(async (opts: StopFlags) => {
        const { stopAction } = await import("../actions/stop.js");
        await stopAction(context, opts);
      });
  },
};

/** `ofs restart [--drain]`: `ofs stop`, then `ofs start` in this process. */
export const restartCommand: CliCommand = {
  register(program, context) {
    serveOptions(
      program
        .command("restart")
        .description(
          "Stop the runner after its running steps, then take its place (ofs stop, then ofs start)",
        )
        .option("--drain", "exit when nothing is runnable"),
    ).action(async (opts: StartFlags) => {
      const { restartAction } = await import("../actions/stop.js");
      await restartAction(context, opts);
    });
  },
};

/**
 * `ofs triggers [--factory F] [--failed] [--json]`: each poll trigger `ofs start` runs (with
 * `--failed`, those whose last poll failed), with its schedule, its last poll and when it is next
 * due. `ofs triggers <automation> [--factory F] [--limit N]
 * [--json]`: that trigger's last polls, newest first. It reads only: it never polls, starts
 * nothing and writes no store. Declared here, beside the command that runs the triggers, so that
 * registering it loads no module of its own (`test/cli/startup.test.ts`; decision 435).
 */
export const triggersCommand: CliCommand = {
  register(program, context) {
    program
      .command("triggers")
      .description(
        "List the poll triggers with their last poll and next due time, or one trigger's polls (reads only)",
      )
      .argument("[automation]", "an automation with a poll trigger: its polls")
      .option(
        "--factory <name-or-dir>",
        "the factory (default: every registered factory)",
      )
      .option("--limit <n>", "how many polls of the automation to show", "20")
      .option(
        "--failed",
        "only the triggers whose last poll failed; exits with 1 when there is one",
      )
      .option("--json", "print as JSON")
      .action(async (automation: string | undefined, opts: TriggersFlags) => {
        const { triggersAction } = await import("../actions/triggers.js");
        await triggersAction(context, automation, opts);
      });
  },
};
