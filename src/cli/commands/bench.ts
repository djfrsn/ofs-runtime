import { writeFileSync } from "node:fs";
import type { Command } from "commander";
import type { AgentDriver } from "../../model/types.js";
import {
  invocationRuntimeOptions,
  type CliCommand,
  type CliIO,
} from "../context.js";
import {
  benchPaths,
  isBenchRunId,
  notWiredMeasureDeps,
  openBenchStore,
  readReport,
  renderMarkdown,
  runBenchmark,
  type BenchReport,
  type MeasureDeps,
  type MeasureFactory,
  type RunBenchmarkOptions,
  type TrialRecord,
} from "../../measure/index.js";
import { runtimeMeasureDeps } from "../../runtime/measure.js";

const collect = (value: string, all: string[]): string[] => [...all, value];

function trialLine(t: TrialRecord): string {
  const reason = t.reason ? ` (${t.reason})` : "";
  const judge = t.judge.label ? `, judge ${t.judge.label} (unvalidated)` : "";
  const outcome =
    t.outcome === "error" && !t.ran ? "error, not run" : t.outcome;
  return `${t.configuration} / ${t.task} #${t.trial}: ${outcome}${reason}${judge}\n`;
}

function print(
  io: CliIO,
  report: BenchReport,
  opts: { json?: boolean; out?: string },
): void {
  const markdown = renderMarkdown(report);
  if (opts.out !== undefined) writeFileSync(opts.out, markdown);
  io.stdout(opts.json ? `${JSON.stringify(report, null, 2)}\n` : markdown);
}

async function withFactory(
  io: CliIO,
  setExitCode: (code: number) => void,
  deps: MeasureDeps,
  selector: string | undefined,
  fn: (f: MeasureFactory) => Promise<void>,
): Promise<void> {
  let opened: MeasureFactory | undefined;
  try {
    opened = await deps.openFactory(selector);
    await fn(opened);
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`);
    setExitCode(1);
  } finally {
    await opened?.close();
  }
}

interface BenchFlags {
  configuration: string[];
  task: string[];
  trials?: string;
  json?: boolean;
  out?: string;
  factory?: string;
  keepWorkspaces?: boolean;
}

/**
 * `ofs bench <suite>`: runs a benchmark suite and prints the comparison report.
 * `ofs bench report <run-id>`: prints the report of an earlier run.
 */
export function createBenchCommand(
  deps: MeasureDeps = notWiredMeasureDeps,
): CliCommand {
  return {
    register(program, { io, setExitCode }) {
      const bench = program
        .command("bench")
        .description(
          "Run a benchmark suite: every configuration x task x trial in clean worktrees; outcomes from code checks",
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
        .option("--keep-workspaces", "keep the trial worktrees for inspection")
        .option(
          "--factory <name-or-dir>",
          "the factory (default: the factory of the current directory)",
        )
        .action(async (suite: string, opts: BenchFlags) => {
          const trials = opts.trials === undefined ? 1 : Number(opts.trials);
          if (!Number.isInteger(trials) || trials < 1) {
            io.stderr("--trials must be a whole number >= 1\n");
            setExitCode(2);
            return;
          }
          await withFactory(io, setExitCode, deps, opts.factory, async (f) => {
            // The runtime's environment decides $OFS_HOME (an in-process caller may inject one).
            const store = openBenchStore(
              f.factory,
              f.env ? { env: f.env } : {},
            );
            const judge: AgentDriver = f.createDriver({ kind: "judge" });
            try {
              const run: RunBenchmarkOptions = {
                factory: f.factory,
                suite,
                store,
                driverFor: (c) =>
                  f.createDriver({ kind: "trial", configuration: c.name }),
                judgeDriver: judge,
                checkouts: f.checkouts,
                trials,
                onTrial: (t) => io.stderr(trialLine(t)),
              };
              if (opts.configuration.length > 0)
                run.configurations = opts.configuration;
              if (opts.task.length > 0) run.tasks = opts.task;
              if (f.defaultHarnessType !== undefined)
                run.defaultHarnessType = f.defaultHarnessType;
              // The runtime's environment is the parent of the cleaned one, never an extra that
              // would win over it (decision 239).
              if (f.commands) run.commands = f.commands;
              if (opts.keepWorkspaces) run.keepWorkspaces = true;
              const { report, files } = await runBenchmark(run);
              print(io, report, opts);
              if (files) io.stderr(`report: ${files.markdown}\n`);
              // A configuration that did not run is a run that stopped with an error: exit 1.
              const notRun = report.summary.filter(
                (s) => s.notRunReason !== undefined,
              );
              for (const s of notRun)
                io.stderr(
                  `configuration ${s.configuration} did not run: ${s.notRunReason ?? ""}\n`,
                );
              setExitCode(notRun.length > 0 ? 1 : 0);
            } finally {
              await judge.close();
              store.close();
            }
          });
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
          const opts = command.optsWithGlobals<{
            json?: boolean;
            out?: string;
            factory?: string;
          }>();
          if (!isBenchRunId(runId)) {
            io.stderr(`not a benchmark run id: ${runId}\n`);
            setExitCode(2);
            return;
          }
          await withFactory(io, setExitCode, deps, opts.factory, async (f) => {
            const report = readReport(benchPaths(f.factory, f.env), runId);
            if (!report)
              throw new Error(
                `no benchmark run ${runId} for factory ${f.factory.name}`,
              );
            print(io, report, opts);
            setExitCode(0);
          });
        });
    },
  };
}

/** The command as the CLI registers it: connected to the runtime assembly of this invocation. */
export const benchCommand: CliCommand = {
  register(program, context) {
    createBenchCommand(
      runtimeMeasureDeps(invocationRuntimeOptions(context.options)),
    ).register(program, context);
  },
};
