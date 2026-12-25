import type { Command } from "commander";
import type { BenchFlags, BenchReportFlags } from "../actions/bench.js";
import type { MeasureDeps } from "../../measure/deps.js";
import type { CliCommand } from "../context.js";
import { lazyRuntimeMeasureDeps } from "../measure-deps.js";

const collect = (value: string, all: string[]): string[] => [...all, value];

/**
 * `ofs bench <suite>`: runs a benchmark suite and prints the comparison report.
 * `ofs bench report <run-id>`: prints the report of an earlier run.
 *
 * Without `deps` the command is not wired to a runtime assembly and says so when it runs
 * (`notWiredMeasureDeps`); the CLI registers `benchCommand`, which is wired.
 */
export function createBenchCommand(deps?: MeasureDeps): CliCommand {
  return {
    register(program, context) {
      const bench = program
        .command("bench")
        .description(
          "Run a benchmark suite: every configuration x task x trial in a fresh copy; outcomes from code checks",
        )
        .argument("<suite>", "suite slug or name")
        .option(
          "--configuration <name>",
          "only this configuration (repeatable)",
          collect,
          [],
        )
        .option("--task <slug>", "only this task (repeatable)", collect, [])
        .option("--trials <n>", "trials per configuration and task (default 1)")
        .option("--json", "print the report as JSON")
        .option(
          "--out <file.md>",
          "also write the Markdown report to this file",
        )
        .option(
          "--keep-workspaces",
          "keep the copies each trial worked in, for inspection",
        )
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .action(async (suite: string, opts: BenchFlags) => {
          const { benchRunAction } = await import("../actions/bench.js");
          await benchRunAction(context, deps, suite, opts);
        });

      bench
        .command("report")
        .description("Print the report of an earlier benchmark run")
        .argument("<run-id>", "run id, e.g. b-k3m9qa")
        .option("--json", "print the report as JSON")
        .option(
          "--out <file.md>",
          "also write the Markdown report to this file",
        )
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .action(async (runId: string, _own: unknown, command: Command) => {
          // `bench` sees the whole command line first and keeps the flags it also declares.
          const opts = command.optsWithGlobals<BenchReportFlags>();
          const { benchReportAction } = await import("../actions/bench.js");
          await benchReportAction(context, deps, runId, opts);
        });
    },
  };
}

/** The command as the CLI registers it: connected to the runtime assembly of this invocation. */
export const benchCommand: CliCommand = {
  register(program, context) {
    createBenchCommand(lazyRuntimeMeasureDeps(context)).register(
      program,
      context,
    );
  },
};
