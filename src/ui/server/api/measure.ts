/**
 * `GET /api/measure`: what each factory's own records say about the quality of its work — the
 * verdicts of every scorer with the state of its agreement record, and the benchmark runs under
 * the factory's folder in `$OFS_HOME`.
 *
 *   ?run=<run-id>   the run to show (default: the newest whose report file reads)
 *   ?factory=<id>   also read that factory's files: how each of its scorers scores (`config`),
 *                   the scorers it declares that have no verdict yet, and its suites (`suites`)
 *
 * Everything here is read, never written: the score verdicts come from the per-factory scores
 * index over the read-only store, the agreement records and the run reports from files that are
 * opened for reading and parsed defensively. A file this version cannot read is reported with its
 * run in the list, so one broken report never takes the view down. Every text in the answer comes
 * from a log or a file and is untrusted; the page shows all of it as text.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { factoryPaths, type FactoryPaths } from "../../../exec/home.js";
import {
  agreementFile,
  benchPaths,
  benchRunDir,
  isBenchRunId,
} from "../../../measure/paths.js";
import {
  costAgainstPassRate,
  emptyScorerTally,
  startOfDay,
  readAgreementNumbers,
  scorerState,
  type CostPassRow,
  type ScorerTally,
} from "../../../numbers/index.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type {
  AgreementView,
  BenchCellView,
  BenchConfigurationView,
  BenchRunRowView,
  BenchRunView,
  BenchTrialView,
  FactoryRefView,
  MeasureResponse,
  ScorerRowView,
} from "../api-types.js";
import {
  EMPTY_REPORT,
  readBenchReport,
  type BenchReport,
  type BenchReportOverride,
  type BenchReportSummary,
  type BenchReportTarget,
  type BenchReportTrial,
} from "../bench-report.js";
import { titleOf, type UiContext } from "../context.js";
import { measureFiles, type MeasureFiles } from "../measure-files.js";
import { scoredOf, weeklyOf } from "../measure-index.js";
import { HttpError } from "../http.js";
import type { Json } from "../../../model/types.js";
import type { Route } from "../routes.js";

// ---------------------------------------------------------------------------
// Reading what a factory keeps on disk
// ---------------------------------------------------------------------------

/** A factory whose state folder this runtime can name. */
interface FactoryDir {
  entry: RegisteredFactory;
  ref: FactoryRefView;
  /** `factories/<id>`: the scorers' agreement records. */
  paths: FactoryPaths;
  /** `factories/<id>/bench`: the benchmark runs. */
  bench: FactoryPaths;
}

function factoryDirs(ctx: UiContext): FactoryDir[] {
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

/** A JSON file, or undefined when it is not there or holds nothing this version can parse. */
function readJsonFile(file: string): Json | undefined {
  if (!existsSync(file)) return undefined;
  try {
    const json: Json = JSON.parse(readFileSync(file, "utf8"));
    return json;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Scorers
// ---------------------------------------------------------------------------

/** Scorer slugs that have a folder under `factories/<id>/scorers/`, agreement record or not. */
function scorerFolders(paths: FactoryPaths): string[] {
  try {
    return readdirSync(join(paths.dir, "scorers"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
}

function scorerRow(dir: FactoryDir, tally: ScorerTally): ScorerRowView {
  // A slug comes from an event or a folder name: `agreementFile` refuses one that could leave the
  // factory's own folder, and a refused one simply has no record.
  let record;
  try {
    record = readAgreementNumbers(
      readJsonFile(agreementFile(dir.paths, tally.slug)),
    );
  } catch {
    record = undefined;
  }
  const state = scorerState(record, tally);
  const row: ScorerRowView = {
    factory: dir.ref,
    slug: tally.slug,
    name: tally.name,
    validated: state.validated,
    state: state.reason,
    verdicts: tally.verdicts,
    passed: tally.passed,
    passRate: tally.passRate,
    last: tally.last.map((v) => ({ ...v })),
  };
  if (record !== undefined) {
    const agreement: AgreementView = {
      n: record.n,
      agreement: record.agreement,
      kappa: record.kappa,
      minSamples: record.minSamples,
      minAgreement: record.minAgreement,
    };
    if (record.computedAt !== undefined)
      agreement.computedAt = record.computedAt;
    row.agreement = agreement;
  }
  return row;
}

/** Gives each verdict shown the first line of its task's request, where the task is on record. */
function titled(ctx: UiContext, dir: FactoryDir, row: ScorerRowView): void {
  const store = ctx.home.tryStore(dir.entry);
  if (!store) return;
  for (const verdict of row.last) {
    const request = store.getTask(verdict.taskId)?.request;
    if (request !== undefined) verdict.title = titleOf(request);
  }
}

/** The weeks of the factory that was asked for: the tasks scored in each, over every scorer. */
function tasksScored(ctx: UiContext, asked: Asked | undefined) {
  const entry = ctx.home.registered().find((one) => one.id === asked?.id);
  if (entry === undefined || !ctx.home.tryStore(entry)) return undefined;
  const today = startOfDay(ctx.now(), ctx.offsetMinutes());
  return scoredOf(ctx.scores(entry).history, today);
}

/** The factory whose files were read for this answer, and what they say. */
interface Asked {
  id: string;
  files: MeasureFiles | undefined;
}

/**
 * One row per scorer of every factory: the ones with verdicts and the ones with a record only;
 * and, of the factory whose files were read, the ones its files declare, scored or not.
 */
function scorerRows(
  ctx: UiContext,
  dirs: readonly FactoryDir[],
  asked: Asked | undefined,
): ScorerRowView[] {
  const rows: ScorerRowView[] = [];
  const today = startOfDay(ctx.now(), ctx.offsetMinutes());
  for (const dir of dirs) {
    // A factory registered but never run has no store and so no verdict; its folder may still hold
    // an agreement record, which is a scorer worth a row.
    const index = ctx.home.tryStore(dir.entry)
      ? ctx.scores(dir.entry)
      : undefined;
    const tallies = index?.scorers ?? new Map<string, ScorerTally>();
    const declared =
      asked?.id === dir.entry.id ? asked.files?.scorers : undefined;
    const slugs = [
      ...new Set([
        ...tallies.keys(),
        ...scorerFolders(dir.paths),
        ...(declared?.keys() ?? []),
      ]),
    ].toSorted();
    for (const slug of slugs) {
      const row = scorerRow(dir, tallies.get(slug) ?? emptyScorerTally(slug));
      row.weekly = weeklyOf(index?.history.get(slug) ?? [], today);
      const config = declared?.get(slug);
      if (config !== undefined) row.config = config;
      if (asked?.id === dir.entry.id) titled(ctx, dir, row);
      rows.push(row);
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// Benchmark runs
// ---------------------------------------------------------------------------

/** A run on disk: its report, or why it cannot be read. */
interface RunFile {
  dir: FactoryDir;
  runId: string;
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

/** Every run under every factory's `bench/runs/`, newest first. */
function runFiles(dirs: readonly FactoryDir[]): RunFile[] {
  const runs: RunFile[] = [];
  for (const dir of dirs) {
    let names: string[];
    try {
      names = readdirSync(join(dir.bench.dir, "runs"), { withFileTypes: true })
        .filter((e) => e.isDirectory() && isBenchRunId(e.name))
        .map((e) => e.name);
    } catch {
      continue;
    }
    for (const runId of names) runs.push(readRunFile(dir, runId));
  }
  return runs.toSorted(
    (a, b) =>
      (b.startedAt ?? "").localeCompare(a.startedAt ?? "") ||
      b.runId.localeCompare(a.runId),
  );
}

/** What the configurations of a run cost together; null when no trial of any reported a cost. */
function reportedCost(report: BenchReport): number | null {
  const reported = report.summary.filter(({ cost }) => cost.reported > 0);
  if (reported.length === 0) return null;
  return reported.reduce((sum, { cost }) => sum + (cost.usd ?? 0), 0);
}

function runRow(run: RunFile): BenchRunRowView {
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

/** What a configuration overrode, in the words the report's own Markdown uses. */
function overridesText(overrides: readonly BenchReportOverride[]): string {
  if (overrides.length === 0) return "factory as declared";
  return overrides
    .map((o) => {
      const worker = o.worker ?? "?";
      if (o.model !== undefined) return `${worker}: ${o.model}`;
      return `${worker}: ${[o.harness.type ?? "(inherited type)", o.harness.model ?? ""].join(" ").trim()}`;
    })
    .join("; ");
}

function targetText(target: BenchReportTarget): string {
  if (target.kind === "worker") return `worker ${target.worker ?? "?"}`;
  if (target.kind === "stage") return `stage ${target.stage ?? "?"}`;
  return "the whole task (scopeMode: task)";
}

function judgeText(judge: BenchReportTrial["judge"]): string | undefined {
  if (judge.label !== undefined) return `${judge.label}, unvalidated`;
  return judge.notRun !== undefined ? `not run (${judge.notRun})` : undefined;
}

function trialView(trial: BenchReportTrial): BenchTrialView {
  const judge = judgeText(trial.judge);
  const view: BenchTrialView = {
    trial: trial.trial,
    outcome: trial.outcome ?? "unknown",
    ran: trial.ran,
    durationMs: trial.durationMs,
    costUsd: trial.usage.costUsd,
  };
  if (trial.reason !== undefined) view.reason = trial.reason;
  if (judge !== undefined) view.judge = judge;
  if (trial.judge.label !== undefined)
    view.judgePassed = trial.judge.label === "pass";
  return view;
}

function configurationView(
  summary: BenchReportSummary,
): BenchConfigurationView {
  const reported = summary.cost.reported;
  const view: BenchConfigurationView = {
    name: summary.configuration ?? "—",
    overrides: overridesText(summary.overrides),
    trials: summary.trials,
    ran: summary.ran,
    pass: summary.pass,
    fail: summary.fail,
    codePassRate: summary.codePassRate,
    // The sum of nothing is not zero dollars: a configuration no adapter reported a cost for has
    // no cost at all (docs/measure.md, "The report").
    costUsd: reported === 0 ? null : summary.cost.usd,
    costReported: reported,
    meanDurationMs: summary.meanDurationMs,
  };
  if (summary.notRunReason !== undefined)
    view.notRunReason = summary.notRunReason;
  return view;
}

function runDetail(run: RunFile): BenchRunView {
  const report = run.report ?? EMPTY_REPORT;
  const suite = report.suite;
  const trials = report.trials;
  const tasks = report.tasks.map((t) => ({
    slug: t.slug ?? "—",
    title: t.title ?? "",
  }));
  const configurations = report.summary.map(configurationView);
  const cells: BenchCellView[] = [];
  for (const configuration of configurations) {
    for (const task of tasks) {
      const mine = trials.filter(
        (t) => t.configuration === configuration.name && t.task === task.slug,
      );
      cells.push({
        configuration: configuration.name,
        task: task.slug,
        trials: mine.map(trialView).toSorted((a, b) => a.trial - b.trial),
      });
    }
  }
  // A verdict is a label the judge gave; whether its adapter reported what the turn cost is a
  // separate question, so the two are counted apart (decision 136). The cost is summed over every
  // judge turn that reported one, a turn that gave no valid label included: it was spent all the same.
  const judged = trials.filter((t) => t.judge.label !== undefined);
  const judgeCosts = trials
    .map((t) => t.judge.usage.costUsd)
    .filter((c) => c !== null);
  const rows: CostPassRow[] = configurations.map((c) => ({
    configuration: c.name,
    costUsd: c.costUsd,
    passRate: c.codePassRate,
    ran: c.ran,
  }));
  const startedAt = run.startedAt;
  const { endedAt, judgeModel } = report;
  const view: BenchRunView = {
    factory: run.dir.ref,
    runId: run.runId,
    suite: {
      slug: suite.slug ?? "—",
      name: suite.name ?? suite.slug ?? "—",
    },
    target: targetText(suite.target),
    trialsPerTask: report.trialsPerTask,
    configurations,
    tasks,
    cells,
    judge: {
      verdicts: judged.length,
      costUsd:
        judgeCosts.length === 0 ? null : judgeCosts.reduce((a, b) => a + b, 0),
      costReported: judgeCosts.length,
    },
    chart: costAgainstPassRate(rows),
  };
  if (startedAt !== undefined) view.startedAt = startedAt;
  if (endedAt !== undefined) view.endedAt = endedAt;
  if (judgeModel !== undefined) view.judgeModel = judgeModel;
  return view;
}

// ---------------------------------------------------------------------------
// The route
// ---------------------------------------------------------------------------

/** The files of the factory `?factory=` names; undefined without it, or for one that is not registered. */
async function askedOf(ctx: UiContext, url: URL): Promise<Asked | undefined> {
  const id = url.searchParams.get("factory");
  const entry = ctx.home.registered().find((one) => one.id === id);
  if (entry === undefined) return undefined;
  const files = await measureFiles(ctx, entry).catch(() => undefined);
  return { id: entry.id, files };
}

async function measure(ctx: UiContext, url: URL): Promise<MeasureResponse> {
  const asked = url.searchParams.get("run");
  if (asked !== null && asked !== "" && !isBenchRunId(asked))
    throw new HttpError(
      400,
      `not a benchmark run id: ${JSON.stringify(asked)}`,
    );
  const files = await askedOf(ctx, url);
  const dirs = factoryDirs(ctx);
  const runs = runFiles(dirs);
  const response: MeasureResponse = {
    now: ctx.nowIso(),
    factories: ctx.home.registered().map((e) => ({ id: e.id, name: e.name })),
    scorers: scorerRows(ctx, dirs, files),
    runs: runs.map(runRow),
  };
  if (files?.files !== undefined) response.suites = files.files.suites;
  const scored = tasksScored(ctx, files);
  if (scored !== undefined) response.tasksScored = scored;
  let shown: RunFile | undefined;
  if (asked !== null && asked !== "") {
    const found = runs.find((r) => r.runId === asked);
    if (!found)
      response.runProblem = {
        runId: asked,
        message: "no benchmark run of this id under any registered factory",
      };
    else if (found.report === undefined)
      response.runProblem = {
        runId: asked,
        message: found.problem ?? "the report file of this run cannot be read",
      };
    else shown = found;
  } else {
    // The newest run whose report reads. A broken one stays in the list with its reason, rather
    // than hiding every run before it.
    shown = runs.find((r) => r.report !== undefined);
  }
  if (shown) response.run = runDetail(shown);
  return response;
}

export const routes: Route[] = [
  { pattern: /^\/api\/measure$/, handle: ({ ctx, url }) => measure(ctx, url) },
];
