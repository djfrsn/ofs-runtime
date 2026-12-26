import type { Command } from "commander";
import type {
  ReviewerBenchDeps,
  ReviewerBenchFlags,
} from "../actions/bench-reviewers.js";
import type { CliCommand } from "../context.js";
import { oldOption } from "../old-option.js";

const collect = (value: string, all: string[]): string[] => [...all, value];

/** `ofs bench reviewers`: the reviewer catch-rate benchmark. A subcommand of `ofs bench`. */
export function createBenchReviewersCommand(
  deps?: ReviewerBenchDeps,
): CliCommand {
  return {
    register(program, context) {
      const bench = program.commands.find((c) => c.name() === "bench");
      if (!bench)
        throw new Error("ofs bench reviewers needs the bench command");
      bench
        .command("reviewers")
        .description(
          "Measure how often reviewer models catch planted bugs (and raise false alarms on clean changes)",
        )
        .option(
          "--configuration <name>",
          "only this reviewer configuration (repeatable)",
          collect,
          [],
        )
        .addOption(
          oldOption("--config <name>", "--configuration").argParser(collect),
        )
        .option("--case <id>", "only this case (repeatable)", collect, [])
        .option(
          "--case-dir <dir>",
          "a case given as plain files, to replay a recorded review round: request.txt, change.diff, and optionally criteria.txt, repair.diff and earlier.json (repeatable; with it the suite's cases run only when --case names them)",
          collect,
          [],
        )
        .option(
          "--keys <dir>",
          "the answer keys of the --case-dir cases, <dir>/<case>/key.json each: a case with a key is scored per planted defect",
        )
        .option(
          "--trials <n>",
          "review each case this many times per configuration (default 1)",
        )
        .addOption(oldOption("--repeat <n>", "--trials"))
        .option(
          "--rules <file>",
          "judge by this file of review rules, as a stage with x-ofs.review.rules does (default: the rules ofs ships)",
        )
        .option(
          "--suite <dir>",
          "directory with cases.yaml and configs.yaml (default: the suite shipped with ofs)",
        )
        .option(
          "--repo <dir>",
          "an existing fixture repository (default: build one in a temp directory)",
        )
        .option("--json", "print the report as JSON")
        .option(
          "--out <file.md>",
          "also write the Markdown report to this file",
        )
        .action(async (_own: unknown, command: Command) => {
          // `bench` sees the whole command line first and keeps the flags it also declares.
          const all = command.optsWithGlobals<ReviewerBenchFlags>();
          const own = command.opts<ReviewerBenchFlags>();
          const { benchReviewersAction } = await import(
            "../actions/bench-reviewers.js"
          );
          await benchReviewersAction(context, deps, { all, own });
        });
    },
  };
}

export const benchReviewersCommand: CliCommand = createBenchReviewersCommand();
