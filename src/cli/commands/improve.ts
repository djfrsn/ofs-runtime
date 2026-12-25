import type { Command } from "commander";
import type {
  ImproveDismissFlags,
  ImproveFlags,
  ImproveListFlags,
} from "../actions/improve.js";
import type {
  ImproveCompareFlags,
  ImproveDiffFlags,
} from "../actions/improve-compare.js";
import type { CliCommand } from "../context.js";
import { lazyRuntimeMeasureDeps } from "../measure-deps.js";

/**
 * `ofs improve [--report] [--factory F] [--pattern <id>] [--task <task>] [--since <time>] [--include-unvalidated] [--json]`,
 * `ofs improve list [--factory F] [--json]`, `ofs improve show <proposal-id> [--factory F] [--json]`,
 * `ofs improve dismiss <proposal-id> [--reason "..."] [--factory F] [--json]`.
 * `ofs improve compare <proposal-id> [--suite <slug>] [--factory F]`, `ofs improve diff <proposal-id> [--factory F]`.
 */
export const improveCommand: CliCommand = {
  register(program, context) {
    const improve = program
      .command("improve")
      .description(
        "Find problems that repeat in a factory's event log and start the task that proposes one change for them (a person starts it; --report only reads)",
      )
      .option(
        "--report",
        "print the signals, patterns and candidates only (no model, changes nothing)",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option(
        "--pattern <id>",
        "propose for this candidate (default: the first candidate without an open proposal)",
      )
      .option(
        "--task <task>",
        "only this task's signals (task id, or a ticket key only one task of the factory carries), each pattern a candidate without the thresholds",
      )
      .option(
        "--since <time>",
        "only signals since this time (ISO date or time, or 90m, 12h, 7d, 2w)",
      )
      .option(
        "--include-unvalidated",
        "count failing scores of unvalidated scorers too (labelled)",
      )
      .option("--json", "print the result as JSON")
      .action(async (opts: ImproveFlags) => {
        const { improveAction } = await import("../actions/improve.js");
        await improveAction(context, opts);
      });

    improve
      .command("list")
      .description(
        "List the factory's proposals with their state (docs/improve.md)",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print the proposals as JSON")
      .action(async (_own: unknown, command: Command) => {
        // `improve` sees the whole command line first and keeps the flags it also declares.
        const opts = command.optsWithGlobals<ImproveListFlags>();
        const { improveListAction } = await import("../actions/improve.js");
        await improveListAction(context, opts);
      });

    improve
      .command("show")
      .description(
        "Show one proposal: what was found, what it asks for, the answers and the task that makes the change (reads only)",
      )
      .argument(
        "<proposal-id>",
        "the proposal id, as ofs improve list shows it",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print the proposal as JSON")
      .action(async (id: string, _own: unknown, command: Command) => {
        const opts = command.optsWithGlobals<ImproveListFlags>();
        const { improveShowAction } = await import("../actions/improve.js");
        await improveShowAction(context, id, opts);
      });

    improve
      .command("dismiss")
      .description(
        "Dismiss an open proposal: its signals are not counted again; one that waits for an answer is rejected, which needs --reason (a person runs it)",
      )
      .argument(
        "<proposal-id>",
        "the proposal id, as ofs improve list shows it",
      )
      .option(
        "--reason <text>",
        "why, for the record and for the next proposal on the same problems",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory (default: the factory of the current directory)",
      )
      .option("--json", "print the record as JSON")
      .action(async (id: string, _own: unknown, command: Command) => {
        const opts = command.optsWithGlobals<ImproveDismissFlags>();
        const { improveDismissAction } = await import("../actions/improve.js");
        await improveDismissAction(context, id, opts);
      });

    improve
      .command("compare")
      .description(
        "Run the benchmark on the factory as it is and as a proposal would make it, from any folder; the reports are written beside the proposal's record (runs agents; a person runs it)",
      )
      .argument(
        "<proposal-id>",
        "the proposal id, as ofs improve list shows it",
      )
      .option("--suite <slug>", "only this suite (default: every suite)")
      .option(
        "--factory <name-or-dir>",
        "the factory, when two registered factories have a proposal of this id",
      )
      .action(async (id: string, _own: unknown, command: Command) => {
        const opts = command.optsWithGlobals<ImproveCompareFlags>();
        const { improveCompareAction } = await import(
          "../actions/improve-compare.js"
        );
        await improveCompareAction(
          context,
          lazyRuntimeMeasureDeps(context),
          id,
          opts,
        );
      });

    improve
      .command("diff")
      .description(
        "Print a proposal's change as a diff, from any folder (reads only)",
      )
      .argument(
        "<proposal-id>",
        "the proposal id, as ofs improve list shows it",
      )
      .option(
        "--factory <name-or-dir>",
        "the factory, when two registered factories have a proposal of this id",
      )
      .action(async (id: string, _own: unknown, command: Command) => {
        const opts = command.optsWithGlobals<ImproveDiffFlags>();
        const { improveDiffAction } = await import(
          "../actions/improve-compare.js"
        );
        await improveDiffAction(context, id, opts);
      });
  },
};
