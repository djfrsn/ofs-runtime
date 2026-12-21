import type { StartFlags } from "../actions/start.js";
import type { TriggersFlags } from "../actions/triggers.js";
import type { CliCommand } from "../context.js";

/** `ofs start [--drain]`: the runtime process for every registered factory. */
export const startCommand: CliCommand = {
  register(program, context) {
    program
      .command("start")
      .description(
        "Run queued, answered and interrupted tasks of every registered factory, within the parallel limit",
      )
      .option("--drain", "exit when nothing is runnable")
      .action(async (opts: StartFlags) => {
        const { startAction } = await import("../actions/start.js");
        await startAction(context, opts);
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
