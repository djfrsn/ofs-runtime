/**
 * The benchmark runs of every factory, for the reads of the control room: the queued ones from the
 * factory's benchmark store, and the ones an earlier version left as a folder with a report. Read
 * defensively and never written: a report this version cannot read is a run with a `problem`.
 *
 *   GET /api/bench-run?run=<run-id>   one queued run: its plan, its state, each trial with its
 *                                     state and time, the cost so far and an estimate of what is left
 */
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { factoryPaths, type FactoryPaths } from "../../../exec/home.js";
import {
  cellKey,
  hasEnded,
  type BenchRunState,
  type BenchTrialState,
} from "../../../measure/bench-run.js";
import {
  benchPaths,
  benchRunDir,
  isBenchRunId,
} from "../../../measure/paths.js";
import type { Json } from "../../../model/types.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { findBenchRun, listBenchRuns } from "../../../runtime/bench-read.js";
import { LookupError } from "../../../runtime/records.js";
import type { BenchRunRowView, FactoryRefView } from "../api-types.js";
import {
  EMPTY_REPORT,
  readBenchReport,
  type BenchReport,
} from "../bench-report.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import type { BenchRunResponse, BenchRunTrialView } from "./bench-run-types.js";

/** A factory whose state folder this runtime can name. */
export interface FactoryDir {
  entry: RegisteredFactory;
  ref: FactoryRefView;
  /** `factories/<id>`: the scorers' agreement records. */
  paths: FactoryPaths;
  /** `factories/<id>/bench`: the benchmark runs. */
  bench: FactoryPaths;
}

export function factoryDirs(ctx: UiContext): FactoryDir[] {
  const out: FactoryDir[] = [];
  for (const entry of ctx.home.registered()) {
    const factory = { name: entry.name, root: entry.path };
    const paths = factoryPaths(factory, ctx.home.env);
    // The registry entry and the state folder disagree (the factory was renamed): the overview
    // already names it, and guessing a folder here would read another factory's records.
    if (paths.id !== entry.id) continue;
    out.push({
      entry,
      ref: { id: entry.id, name: entry.name },
      paths,
      bench: benchPaths(factory, ctx.home.env),
    });
  }
  return out;
}

/** A run: its report, or why it cannot be read; and how it stands when it was queued. */
export interface RunFile {
  dir: FactoryDir;
  runId: string;
  /** Absent for a run of a version that queued none. */
  queued?: BenchRunState;
  report?: BenchReport;
  problem?: string;
  startedAt?: string;
}

function readRunFile(dir: FactoryDir, runId: string): RunFile {
  const file = join(benchRunDir(dir.bench, runId), "report.json");
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    // The reason an open failed names the file it tried, and no path of this machine ever goes
    // into a response: the run folder is there, the report is not, and that is the whole of it.
    return {
      dir,
      runId,
      problem: "the report file of this run (report.json) cannot be opened",
    };
  }
  let raw: Json;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    // `JSON.parse` throws a SyntaxError, whose message says where the text stops being JSON.
    const reason = error instanceof Error ? error.message : String(error);
    return {
      dir,
      runId,
      problem: `the report file of this run cannot be read: ${reason}`,
    };
  }
  const report = readBenchReport(raw);
  if (report === undefined) {
    return {
      dir,
      runId,
      problem: "the report file of this run is not a benchmark report",
    };
  }
  const run: RunFile = { dir, runId, report };
  if (report.startedAt !== undefined) run.startedAt = report.startedAt;
  return run;
}

/** The folders of runs under a factory's `bench/runs/`. */
function runFolders(dir: FactoryDir): string[] {
  try {
    return readdirSync(join(dir.bench.dir, "runs"), { withFileTypes: true })
      .filter((e) => e.isDirectory() && isBenchRunId(e.name))
      .map((e) => e.name);
  } catch {
    return [];
  }
}

/** A queued run. Only one that succeeded or failed must have a report: a missing one is its problem. */
function queuedRun(dir: FactoryDir, queued: BenchRunState): RunFile {
  const { runId, startedAt, queuedAt, status } = queued;
  const run: RunFile = {
    ...(hasEnded(queued) ? readRunFile(dir, runId) : { dir, runId }),
    queued,
    startedAt: startedAt ?? queuedAt,
  };
  if (status === "cancelled") delete run.problem;
  return run;
}

/** Every run of every factory, newest first: the queued ones, and the folders older runs left. */
export function runFiles(
  ctx: UiContext,
  dirs: readonly FactoryDir[],
): RunFile[] {
  const runs = dirs.flatMap((dir) => {
    const queued = listBenchRuns(dir.entry, ctx.home.env);
    const known = new Set(queued.map(({ runId }) => runId));
    return [
      ...queued.map((run) => queuedRun(dir, run)),
      ...runFolders(dir)
        .filter((runId) => !known.has(runId))
        .map((runId) => readRunFile(dir, runId)),
    ];
  });
  return runs.toSorted(
    (a, b) =>
      (b.startedAt ?? "").localeCompare(a.startedAt ?? "") ||
      b.runId.localeCompare(a.runId),
  );
}

/** What the page is told of a run that has no report to show. */
export function noReport({ queued }: RunFile): string {
  if (queued === undefined) return "the report file of this run cannot be read";
  return hasEnded(queued)
    ? `this run ${queued.status === "cancelled" ? "was cancelled" : queued.status} and wrote no report`
    : `this run is ${queued.status}: its report is written when it ends`;
}

/** What the configurations of a run cost together; null when no trial of any reported a cost. */
function reportedCost(report: BenchReport): number | null {
  const reported = report.summary.filter(({ cost }) => cost.reported > 0);
  if (reported.length === 0) return null;
  return reported.reduce((sum, { cost }) => sum + (cost.usd ?? 0), 0);
}

/**
 * A text of a run or a trial without the folders of this machine that are known: the state folder,
 * the factory, the mapped checkouts and the person's home. Another path an agent wrote stays.
 */
export function withoutFolders(
  { home }: UiContext,
  entry: RegisteredFactory,
  text: string,
): string {
  const named: Array<[folder: string, name: string]> = [
    [home.home, "$OFS_HOME"],
    [entry.path, "<factory>"],
    ...Object.values(home.config().checkouts).map(
      (folder): [string, string] => [folder, "<checkout>"],
    ),
    [home.env["HOME"] ?? homedir(), "$HOME"],
  ];
  return (
    named
      // One in another is named first; the root of a disk is in every path.
      .toSorted(([a], [b]) => b.length - a.length)
      .filter(([folder]) => folder.length > 1)
      .reduce(
        (told, [folder, name]) => told.replaceAll(folder, () => name),
        text,
      )
  );
}

/** The row of a queued run, from its plan and its log: it needs no report. */
function queuedRow(
  ctx: UiContext,
  { entry, ref }: FactoryDir,
  run: BenchRunState,
): BenchRunRowView {
  const { plan, status, startedAt, endedAt, reason } = run;
  const row: BenchRunRowView = {
    factory: ref,
    runId: run.runId,
    suite: plan.suite.name,
    suiteSlug: plan.suite.slug,
    state: status,
    configurations: plan.configurations.length,
    tasks: plan.tasks.length,
    trials: run.trials.length,
    costUsd: run.costUsd,
  };
  if (startedAt !== undefined) row.startedAt = startedAt;
  if (endedAt !== undefined) row.endedAt = endedAt;
  if (reason !== undefined) row.reason = withoutFolders(ctx, entry, reason);
  return row;
}

export function runRow(ctx: UiContext, run: RunFile): BenchRunRowView {
  if (run.queued !== undefined) {
    const row = queuedRow(ctx, run.dir, run.queued);
    if (run.problem !== undefined) row.problem = run.problem;
    return row;
  }
  const report = run.report ?? EMPTY_REPORT;
  const row: BenchRunRowView = {
    factory: run.dir.ref,
    runId: run.runId,
    suite: report.suite.name ?? report.suite.slug ?? "—",
    configurations: report.configurations.length,
    tasks: report.tasks.length,
    trials: report.trials.length,
  };
  if (report.suite.slug !== undefined) row.suiteSlug = report.suite.slug;
  if (run.startedAt !== undefined) row.startedAt = run.startedAt;
  if (run.problem !== undefined) row.problem = run.problem;
  if (report.endedAt !== undefined) row.endedAt = report.endedAt;
  if (run.report !== undefined) row.costUsd = reportedCost(run.report);
  return row;
}

// ---------------------------------------------------------------------------
// One queued run
// ---------------------------------------------------------------------------

function trialView(
  trial: BenchTrialState,
  {
    costUnknown,
    told,
  }: { costUnknown: boolean; told: (text: string) => string },
): BenchRunTrialView {
  const { configuration, task, trial: number, state, attempt } = trial;
  const view: BenchRunTrialView = { configuration, task, trial: number, state };
  if (attempt === undefined) return view;
  view.startedAt = attempt.startedAt;
  if (costUnknown) view.costUnknown = true;
  if (attempt.judgeWaitsFor !== undefined) view.verdictWaits = true;
  const { ended } = attempt;
  if (ended === undefined) return view;
  view.endedAt = ended.at;
  view.outcome = ended.outcome;
  view.ran = ended.ran;
  if (ended.timedOut === true) view.outOfTime = true;
  if (ended.durationMs !== undefined) view.durationMs = ended.durationMs;
  if (ended.costUsd !== undefined) view.costUsd = ended.costUsd;
  if (ended.reason !== undefined) view.reason = told(ended.reason);
  return view;
}

/** The queued run with this id, in the factories of this home. */
function found(ctx: UiContext, runId: string) {
  try {
    return findBenchRun(ctx.home.registered(), ctx.home.env, runId);
  } catch (error) {
    if (error instanceof LookupError) throw new HttpError(404, error.message);
    throw error;
  }
}

function benchRun(ctx: UiContext, url: URL): BenchRunResponse {
  const runId = url.searchParams.get("run") ?? "";
  if (!isBenchRunId(runId))
    throw new HttpError(400, "name a benchmark run: ?run=<run-id>");
  const { entry, run, estimate } = found(ctx, runId);
  const told = (text: string) => withoutFolders(ctx, entry, text);
  const { plan, status, now, queuedAt, startedAt, endedAt } = run;
  const lost = new Set(
    run.attempts.filter((a) => a.ended?.costUnknown === true).map(cellKey),
  );
  const answer: BenchRunResponse = {
    factory: { id: entry.id, name: entry.name },
    runId,
    plan,
    state: status,
    now,
    queuedAt,
    trials: run.trials.map((trial) =>
      trialView(trial, { costUnknown: lost.has(cellKey(trial)), told }),
    ),
    cut: run.attempts.filter(({ ended }) => ended?.cut === true).length,
    costUsd: run.costUsd,
    costUnknown: run.costUnknown,
    estimate,
  };
  if (run.queuedBy !== undefined) answer.queuedBy = run.queuedBy;
  if (startedAt !== undefined) answer.startedAt = startedAt;
  if (endedAt !== undefined) answer.endedAt = endedAt;
  if (run.cancelled !== undefined) answer.cancelled = run.cancelled;
  if (run.reason !== undefined) answer.reason = told(run.reason);
  if (run.waiting !== undefined) answer.waiting = told(run.waiting.reason);
  return answer;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/bench-run$/,
    handle: ({ ctx, url }) => benchRun(ctx, url),
  },
];
