/** The work of `ofs bench`; `src/cli/commands/bench.ts` declares the command. */
import { writeFileSync } from "node:fs";
import { personActor } from "../../runtime/actor.js";
import { chooseFactory } from "../../runtime/choose-factory.js";
import {
  benchFolder,
  findBenchRun,
  listBenchRuns,
  type BenchRunDetail,
} from "../../runtime/bench-read.js";
import {
  cancelBenchRun,
  hurryBenchRun,
  queueBenchRun,
} from "../../runtime/bench-queue.js";
import { LookupError } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import { isBenchRunId } from "../../measure/paths.js";
import { MeasureError } from "../../measure/scorers.js";
import { renderMarkdown, type BenchReport } from "../../measure/report.js";
import { readReport } from "../../measure/report-files.js";
import { runLine, runText } from "../bench-text.js";
import { followBenchRun, runnerHint } from "../bench-wait.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { json, withRuntime } from "../shared.js";

export interface BenchFlags {
  name?: string;
  configuration: string[];
  task: string[];
  trials?: string;
  branch?: string;
  now?: boolean;
  wait?: boolean;
  json?: boolean;
  factory?: string;
}

/** The flags of the subcommands, as `optsWithGlobals` hands them over. */
export interface BenchRunFlags {
  json?: boolean;
  out?: string;
  factory?: string;
}

function printReport(
  io: CliIO,
  report: BenchReport,
  opts: Pick<BenchRunFlags, "json" | "out">,
): void {
  const markdown = renderMarkdown(report);
  if (opts.out !== undefined) writeFileSync(opts.out, markdown);
  if (opts.json) json(io, report);
  else io.stdout(markdown);
}

function trialsOf(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const trials = Number(text);
  if (!Number.isInteger(trials) || trials < 1)
    throw new MeasureError("--trials must be a whole number >= 1");
  return trials;
}

const named = (names: string[]) => (names.length === 0 ? undefined : names);

/** `ofs bench <suite>`: queues a run and says what it will cost; with `--wait`, prints its report. */
export async function benchQueueAction(
  context: CliContext,
  suite: string,
  opts: BenchFlags,
): Promise<void> {
  const { io } = context;
  await withRuntime(context, async (runtime) => {
    humanTerminal(context, runtime, "start a benchmark run");
    const entry = await chooseFactory(runtime, opts.factory);
    const queued = await queueBenchRun(
      runtime,
      entry,
      {
        suite,
        name: opts.name,
        configurations: named(opts.configuration),
        tasks: named(opts.task),
        trials: trialsOf(opts.trials),
        branch: opts.branch,
        now: opts.now,
      },
      personActor(runtime),
    );
    if (opts.wait !== true) {
      if (opts.json) json(io, viewOf(queued));
      else io.stdout(runText(queued));
      io.stderr(runnerHint(runtime));
      return EXIT.ok;
    }
    io.stderr(`${runText(queued)}${runnerHint(runtime)}`);
    const { run } = await followBenchRun(runtime, io, queued);
    const report = readReport(benchFolder(entry, runtime.env), run.runId);
    if (report === undefined) io.stderr(runText({ ...queued, run }));
    else printReport(io, report, opts);
    if (run.reason !== undefined) io.stderr(`${run.reason}\n`);
    return run.status === "succeeded" ? EXIT.ok : EXIT.failed;
  });
}

/** What `--json` prints of a run: the same as the control room is given, less the factory's folder. */
const viewOf = ({ entry, run, estimate }: BenchRunDetail) => ({
  factory: { id: entry.id, name: entry.name },
  ...run,
  estimate,
});

/** The factories an id is looked up in: the one named, or every registered one. */
const lookIn = (runtime: Runtime, { factory }: BenchRunFlags) =>
  factory === undefined ? runtime.factories() : [runtime.factory(factory)];

/** `ofs bench list`: the queued runs of the factory, newest first. */
export async function benchListAction(
  context: CliContext,
  opts: BenchRunFlags,
): Promise<void> {
  await withRuntime(context, async (runtime) => {
    const entry = await chooseFactory(runtime, opts.factory);
    const runs = listBenchRuns(entry, runtime.env);
    if (opts.json) json(context.io, runs);
    else if (runs.length === 0)
      context.io.stdout(`no benchmark run was queued for ${entry.name}\n`);
    else context.io.stdout(runs.map(runLine).join(""));
    return EXIT.ok;
  });
}

/** `ofs bench show <run>`: the plan, the state, the cost so far and an estimate of what is left. */
export async function benchShowAction(
  context: CliContext,
  runId: string,
  opts: BenchRunFlags,
): Promise<void> {
  await withRuntime(context, (runtime) => {
    const found = findBenchRun(lookIn(runtime, opts), runtime.env, runId);
    if (opts.json) json(context.io, viewOf(found));
    else context.io.stdout(runText(found));
    return EXIT.ok;
  });
}

/** `ofs bench cancel <run>`: no further trial starts, and the running ones finish. */
export async function benchCancelAction(
  context: CliContext,
  runId: string,
): Promise<void> {
  await withRuntime(context, (runtime) => {
    humanTerminal(context, runtime, "cancel a benchmark run");
    const { run } = cancelBenchRun(runtime, runId, personActor(runtime));
    context.io.stdout(
      run.status === "cancelled"
        ? `benchmark run ${runId} cancelled before its first trial\n`
        : `benchmark run ${runId}: no further trial starts; the running ones finish and the report says what is missing\n`,
    );
    return EXIT.ok;
  });
}

/** `ofs bench now <run>`: its trials go ahead of the tasks that wait. */
export async function benchNowAction(
  context: CliContext,
  runId: string,
): Promise<void> {
  await withRuntime(context, (runtime) => {
    humanTerminal(context, runtime, "put a benchmark run first");
    hurryBenchRun(runtime, runId, personActor(runtime));
    context.io.stdout(
      `benchmark run ${runId}: its trials start before the tasks that wait; running tasks are left alone\n`,
    );
    context.io.stderr(runnerHint(runtime));
    return EXIT.ok;
  });
}

/** `ofs bench report <run>`: prints the report of a run that ended. */
export async function benchReportAction(
  context: CliContext,
  runId: string,
  opts: BenchRunFlags,
): Promise<void> {
  await withRuntime(context, (runtime) => {
    if (!isBenchRunId(runId))
      throw new LookupError(`not a benchmark run id: ${runId}`);
    for (const entry of lookIn(runtime, opts)) {
      const report = readReport(benchFolder(entry, runtime.env), runId);
      if (report === undefined) continue;
      printReport(context.io, report, opts);
      return EXIT.ok;
    }
    throw new LookupError(
      `no report of a benchmark run ${runId}; ofs bench show says how a queued run stands`,
    );
  });
}
