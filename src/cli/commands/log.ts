import type { PublishedFlags } from "../actions/events.js";
import type { LogFlags } from "../actions/log.js";
import type { CliCommand } from "../context.js";

/** `ofs log <task> [--json]`: the task's event log (text, or JSON Lines as stored). */
export const logCommand: CliCommand = {
  register(program, context) {
    program
      .command("log")
      .description("Print a task's event log")
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--json", "one JSON event per line, as stored")
      .action(async (taskId: string, opts: LogFlags) => {
        const { logAction } = await import("../actions/log.js");
        await logAction(context, taskId, opts);
      });
  },
};

/**
 * `ofs events published [--factory F] [--after <cursor>] [--type <t>]... [--limit N] [--json]`: the
 * events a plugin may see, read from the log. It writes nothing, so an agent may run it.
 */
export const eventsCommand: CliCommand = {
  register(program, context) {
    program
      .command("events")
      .description("Read what the runtime publishes about its tasks")
      .command("published")
      .description(
        "Print a factory's published events, the ones a plugin may see (reads only)",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--after <cursor>", "only the events after this cursor")
      .option(
        "--type <type>",
        "only events of this type (repeatable)",
        (type: string, before: string[] | undefined) => [
          ...(before ?? []),
          type,
        ],
      )
      .option("--limit <n>", "at most this many events", "100")
      .option("--json", "one JSON object per line: the cursor and the event")
      .action(async (opts: PublishedFlags) => {
        const { publishedAction } = await import("../actions/events.js");
        await publishedAction(context, opts);
      });
  },
};
