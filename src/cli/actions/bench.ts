/** The work of `ofs bench`; `src/cli/commands/bench.ts` declares the command. */
import { writeFileSync } from "node:fs";
import type { AgentDriver } from "../../model/types.js";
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
import type { CliContext, CliIO } from "../context.js";

export interface BenchFlags {
  configuration: string[];
  task: string[];
  trials?: string;
  json?: boolean;
  out?: string;
  factory?: string;
  keepWorkspaces?: boolean;
}

/** The flags of `ofs bench report`, as `optsWithGlobals` hands them over. */
export interface BenchReportFlags {
  json?: boolean;
  out?: string;
  factory?: string;
}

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

/** Runs a benchmark suite: every configuration x task x trial in a fresh copy. */
export async function benchRunAction(
  context: CliContext,
  deps: MeasureDeps | undefined,
  suite: string,
  opts: BenchFlags,
): Promise<void> {
  const { io, setExitCode } = context;
  const measure = deps ?? notWiredMeasureDeps;
  const trials = opts.trials === undefined ? 1 : Number(opts.trials);
  if (!Number.isInteger(trials) || trials < 1) {
    io.stderr("--trials must be a whole number >= 1\n");
    setExitCode(2);
    return;
  }
  await withFactory(io, setExitCode, measure, opts.factory, async (f) => {
    // The runtime's environment decides $OFS_HOME (an in-process caller may inject one).
    const store = openBenchStore(f.factory, f.env ? { env: f.env } : {});
    const judge: AgentDriver = f.createDriver({ kind: "judge" });
    try {
      const run: RunBenchmarkOptions = {
        factory: f.factory,
        suite,
        store,
        driverFor: ({ name }, hiddenFiles) =>
          f.createDriver({ kind: "trial", configuration: name, hiddenFiles }),
        judgeDriver: judge,
        checkouts: f.checkouts,
        trials,
        actor: f.actor,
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
      if (f.trialIsolation) run.isolation = f.trialIsolation;
      if (opts.keepWorkspaces) run.keepWorkspaces = true;
      const { report, files } = await runBenchmark(run);
      print(io, report, opts);
      if (files) io.stderr(`report: ${files.markdown}\n`);
      // A configuration that did not run is a run that stopped with an error: exit 1.
      const notRun = report.summary.filter((s) => s.notRunReason !== undefined);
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
}

/** Prints the report of an earlier benchmark run. */
export async function benchReportAction(
  context: CliContext,
  deps: MeasureDeps | undefined,
  runId: string,
  opts: BenchReportFlags,
): Promise<void> {
  const { io, setExitCode } = context;
  const measure = deps ?? notWiredMeasureDeps;
  if (!isBenchRunId(runId)) {
    io.stderr(`not a benchmark run id: ${runId}\n`);
    setExitCode(2);
    return;
  }
  await withFactory(io, setExitCode, measure, opts.factory, async (f) => {
    const report = readReport(benchPaths(f.factory, f.env), runId);
    if (!report)
      throw new Error(
        `no benchmark run ${runId} for factory ${f.factory.name}`,
      );
    print(io, report, opts);
    setExitCode(0);
  });
}
