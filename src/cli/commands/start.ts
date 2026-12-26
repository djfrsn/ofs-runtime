import type { StartFlags } from "../actions/start.js";
import type { StatusFlags } from "../actions/status.js";
import type { StopTaskFlags } from "../actions/pause.js";
import type { TriggerRunFlags } from "../actions/trigger-run.js";
import type { TriggersFlags } from "../actions/triggers.js";
import type { CliCommand } from "../context.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";
import type { Command } from "commander";

/** The options of `--serve`, the same for `ofs start` and `ofs restart`. */
function serveOptions(command: Command): Command {
  return command
    .option(
      "--serve",
      "also serve the control room on 127.0.0.1, in a process this one supervises",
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

/** `ofs start [--drain] [--take-over]`: the runner for every registered factory. */
export const startCommand: CliCommand = {
  register(program, context) {
    serveOptions(
      program
        .command("start")
        .description(
          "Run queued, answered and interrupted tasks of every registered factory, within the parallel limit",
        )
        .option("--drain", "exit when nothing is runnable")
        .option(
          "--take-over",
          "take over from the runner that is alive: it ends the steps it has and exits, and this one takes every later step",
        ),
    ).action(async (opts: StartFlags) => {
      const { startAction } = await import("../actions/start.js");
      await startAction(context, opts);
    });
  },
};

/**
 * `ofs stop [--now]`: asks the runner of this `$OFS_HOME` to stop, and waits for it.
 * `ofs stop <task> [--note "..."] [--as <delegate>] [--cut-command]`: ends the running step of one
 * task and pauses that task; the runner and every other task go on.
 */
export const stopCommand: CliCommand = {
  register(program, context) {
    program
      .command("stop")
      .description(
        "Stop the runner (ofs start) after its running steps, and wait until it has exited; with a task, end that task's running step now and pause only that task",
      )
      .argument(
        "[task]",
        "stop this one task, not the runner: a task id, or a ticket key only one task carries",
      )
      .option(
        "--now",
        "quit at once: the running steps are stopped and run again at the next start",
      )
      .option("--note <text>", "with a task: why (kept in the log)")
      .option(
        "--as <delegate>",
        "with a task: stop it as a delegate the machine config gives this command for the task's factory (`delegates.<name>.commands`)",
      )
      .option(
        "--cut-command",
        "with a task: stop it also while the command of a stage runs, which is not run again by itself",
      )
      .action(async (task: string | undefined, opts: StopTaskFlags) => {
        if (task !== undefined) {
          const { pauseAction } = await import("../actions/pause.js");
          await pauseAction(context, task, "stop", opts);
          return;
        }
        const { stopAction } = await import("../actions/stop.js");
        await stopAction(context, opts);
      });
  },
};

/** `ofs status [--json]`: the runner of this `$OFS_HOME`. Reads only. */
export const statusCommand: CliCommand = {
  register(program, context) {
    program
      .command("status")
      .description(
        "Show whether a runner is alive, how many tasks it runs, and whether one is handing over to it (reads only)",
      )
      .option("--json", "print as JSON")
      .action(async (opts: StatusFlags) => {
        const { statusAction } = await import("../actions/status.js");
        statusAction(context, opts);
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
 * `ofs triggers [--factory F] [--failed] [--json]`: each poll trigger and each schedule `ofs start`
 * fires (with `--failed`, those that failed last), with its last run and when it is next due.
 * `ofs triggers <automation> [--factory F] [--limit N] [--json]`: that automation's last runs,
 * newest first. Both read only. `ofs triggers run <automation> [--factory F] [--json]` asks the
 * runner to run one now. Declared here, beside the command that runs the triggers, so that
 * registering it loads no module of its own (`test/cli/startup.test.ts`; decision 435).
 */
export const triggersCommand: CliCommand = {
  register(program, context) {
    const triggers = program
      .command("triggers")
      .description(
        "List the polls and schedules the runner fires, each with its last run and next due time, or one automation's runs (reads only)",
      )
      .argument(
        "[automation]",
        "an automation: its polls, or the starts of its task",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: every registered factory)",
      )
      .option("--limit <n>", "how many runs of the automation to show", "20")
      .option(
        "--failed",
        "only the triggers whose last run failed; exits with 1 when there is one",
      )
      .option("--json", "print as JSON")
      .action(async (automation: string | undefined, opts: TriggersFlags) => {
        const { triggersAction } = await import("../actions/triggers.js");
        await triggersAction(context, automation, opts);
      });
    triggers
      .command("run")
      .description(
        "Run an automation now, on or off in its file: the runner polls once, or starts its one task",
      )
      .argument("<automation>", "the automation: its folder under automations/")
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the one of this directory, or the only one)",
      )
      .option("--json", "print as JSON")
      // `ofs triggers` has these flags too and takes them wherever they stand, so both are read.
      .action(
        async (
          automation: string,
          _flags: TriggerRunFlags,
          command: Command,
        ) => {
          const { triggerRunAction } = await import(
            "../actions/trigger-run.js"
          );
          await triggerRunAction(
            context,
            automation,
            command.optsWithGlobals<TriggerRunFlags>(),
          );
        },
      );
  },
};
