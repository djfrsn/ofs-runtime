/**
 * `GET /api/measure`: what each factory's own records say about the quality of its work — the
 * counts and the cost of every scorer, the grades of a validated one, and the benchmark runs under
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
import { isBenchRunId } from "../../../measure/paths.js";
import { failureWithoutAnswer } from "../../../measure/trust.js";
import {
  costAgainstPassRate,
  type CostPassRow,
} from "../../../numbers/index.js";
import type {
  BenchCellView,
  BenchConfigurationView,
  BenchRunView,
  BenchTrialView,
  MeasureResponse,
} from "../api-types.js";
import {
  EMPTY_REPORT,
  type BenchReportOverride,
  type BenchReportSummary,
  type BenchReportTarget,
  type BenchReportTrial,
} from "../bench-report.js";
import type { UiContext } from "../context.js";
import { measureFiles } from "../measure-files.js";
import {
  factoryDirs,
  noReport,
  runFiles,
  runRow,
  type RunFile,
} from "./bench-runs.js";
import { scorerRows, type Asked } from "./measure-scorers.js";
import { tasksScored } from "./measure-tasks.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";

// ---------------------------------------------------------------------------
// Benchmark runs
// ---------------------------------------------------------------------------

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

/** Whether the judge gave a verdict; a report of an earlier version has the verdict itself. */
const judged = (judge: BenchReportTrial["judge"]) =>
  judge.graded || judge.label !== undefined;

function judgeText(judge: BenchReportTrial["judge"]): string | undefined {
  if (judged(judge)) return "graded";
  return judge.notRun !== undefined
    ? `not run (${failureWithoutAnswer(judge.notRun)})`
    : undefined;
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
  if (trial.checks.some((check) => check.timedOut)) view.timedOut = true;
  if (trial.timedOut) view.outOfTime = true;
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

type RunFacts = Pick<
  BenchRunView,
  "commit" | "branch" | "startedBy" | "limitSeconds" | "verdict"
>;

/** How the run was started, and the verdict, as they are recorded: what is not is left out. */
function factsOf({ queued, report = EMPTY_REPORT }: RunFile): RunFacts {
  const facts: RunFacts = {};
  const { commit, branch } = report.run.factory;
  const limits = report.trials.flatMap(
    ({ limits: of }) => of.agentSeconds ?? [],
  );
  if (commit !== undefined) facts.commit = commit;
  if (branch !== undefined) facts.branch = branch;
  if (queued?.queuedBy !== undefined) facts.startedBy = queued.queuedBy.name;
  if (limits.length > 0) facts.limitSeconds = Math.max(...limits);
  if (report.verdict !== undefined) facts.verdict = report.verdict;
  return facts;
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
  const verdicts = trials.filter((t) => judged(t.judge)).length;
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
      verdicts,
      costUsd:
        judgeCosts.length === 0 ? null : judgeCosts.reduce((a, b) => a + b, 0),
      costReported: judgeCosts.length,
    },
    chart: costAgainstPassRate(rows),
  };
  if (startedAt !== undefined) view.startedAt = startedAt;
  if (endedAt !== undefined) view.endedAt = endedAt;
  if (judgeModel !== undefined) view.judgeModel = judgeModel;
  return { ...view, ...factsOf(run) };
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
  const runs = runFiles(ctx, dirs);
  const response: MeasureResponse = {
    now: ctx.nowIso(),
    factories: ctx.home.registered().map((e) => ({ id: e.id, name: e.name })),
    scorers: scorerRows(ctx, dirs, files),
    runs: runs.map((run) => runRow(ctx, run)),
  };
  if (files?.files !== undefined) response.suites = files.files.suites;
  const scored = tasksScored(ctx, files?.id);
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
        message: found.problem ?? noReport(found),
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
