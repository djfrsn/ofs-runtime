/**
 * `GET /api/measure`: what each factory's own records say about the quality of its work — the
 * verdicts of every scorer with the state of its agreement record, and the benchmark runs under
 * the factory's folder in `$OFS_HOME`.
 *
 *   ?run=<run-id>   the run to show (default: the newest whose report file reads)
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
  readAgreementNumbers,
  scorerState,
  type CostPassRow,
  type ScorerTally,
} from "../../../numbers/index.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type {
  BenchCellView,
  BenchConfigurationView,
  BenchRunRowView,
  BenchRunView,
  BenchTrialView,
  FactoryRefView,
  MeasureResponse,
  ScorerRowView,
} from "../../web/api-types.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";

// ---------------------------------------------------------------------------
// Reading what a factory keeps on disk
// ---------------------------------------------------------------------------

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const asList = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.map(asObject) : [];
const asText = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const asNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const asCount = (value: unknown): number => asNumber(value) ?? 0;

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
function readJsonFile(file: string): unknown {
  if (!existsSync(file)) return undefined;
  try {
    return JSON.parse(readFileSync(file, "utf8"));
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
    row.agreement = {
      n: record.n,
      agreement: record.agreement,
      kappa: record.kappa,
      minSamples: record.minSamples,
      minAgreement: record.minAgreement,
      ...(record.computedAt !== undefined
        ? { computedAt: record.computedAt }
        : {}),
    };
  }
  return row;
}

/** One row per scorer of every factory: the ones with verdicts and the ones with a record only. */
function scorerRows(
  ctx: UiContext,
  dirs: readonly FactoryDir[],
): ScorerRowView[] {
  const rows: ScorerRowView[] = [];
  for (const dir of dirs) {
    // A factory registered but never run has no store and so no verdict; its folder may still hold
    // an agreement record, which is a scorer worth a row.
    const tallies = ctx.home.tryStore(dir.entry)
      ? ctx.scores(dir.entry).scorers
      : new Map<string, ScorerTally>();
    const slugs = [
      ...new Set([...tallies.keys(), ...scorerFolders(dir.paths)]),
    ].toSorted();
    for (const slug of slugs)
      rows.push(scorerRow(dir, tallies.get(slug) ?? emptyScorerTally(slug)));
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
  report?: Record<string, unknown>;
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
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return {
      dir,
      runId,
      problem: `the report file of this run cannot be read: ${(error as Error).message}`,
    };
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return {
      dir,
      runId,
      problem: "the report file of this run is not a benchmark report",
    };
  }
  const report = raw as Record<string, unknown>;
  const startedAt = asText(report["startedAt"]);
  return {
    dir,
    runId,
    report,
    ...(startedAt !== undefined ? { startedAt } : {}),
  };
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

function runRow(run: RunFile): BenchRunRowView {
  const report = run.report ?? {};
  const row: BenchRunRowView = {
    factory: run.dir.ref,
    runId: run.runId,
    suite:
      asText(asObject(report["suite"])["name"]) ??
      asText(asObject(report["suite"])["slug"]) ??
      "—",
    configurations: asList(report["configurations"]).length,
    tasks: asList(report["tasks"]).length,
    trials: asList(report["trials"]).length,
  };
  if (run.startedAt !== undefined) row.startedAt = run.startedAt;
  if (run.problem !== undefined) row.problem = run.problem;
  return row;
}

/** What a configuration overrode, in the words the report's own Markdown uses. */
function overridesText(overrides: unknown): string {
  const list = asList(overrides);
  if (list.length === 0) return "factory as declared";
  return list
    .map((o) => {
      const worker = asText(o["worker"]) ?? "?";
      const model = asText(o["model"]);
      if (model !== undefined) return `${worker}: ${model}`;
      const harness = asObject(o["harness"]);
      return `${worker}: ${[asText(harness["type"]) ?? "(inherited type)", asText(harness["model"]) ?? ""].join(" ").trim()}`;
    })
    .join("; ");
}

function targetText(target: unknown): string {
  const t = asObject(target);
  const kind = asText(t["kind"]);
  if (kind === "worker") return `worker ${asText(t["worker"]) ?? "?"}`;
  if (kind === "stage") return `stage ${asText(t["stage"]) ?? "?"}`;
  return "the whole task (scopeMode: task)";
}

function judgeText(judge: Record<string, unknown>): string | undefined {
  const label = asText(judge["label"]);
  if (label !== undefined) return `${label}, unvalidated`;
  const notRun = asText(judge["notRun"]);
  return notRun !== undefined ? `not run (${notRun})` : undefined;
}

function trialView(trial: Record<string, unknown>): BenchTrialView {
  const judge = judgeText(asObject(trial["judge"]));
  const reason = asText(trial["reason"]);
  const view: BenchTrialView = {
    trial: asCount(trial["trial"]),
    outcome: asText(trial["outcome"]) ?? "unknown",
    ran: trial["ran"] === true,
    durationMs: asNumber(trial["durationMs"]),
    costUsd: asNumber(asObject(trial["usage"])["costUsd"]),
  };
  if (reason !== undefined) view.reason = reason;
  if (judge !== undefined) view.judge = judge;
  return view;
}

function configurationView(
  summary: Record<string, unknown>,
): BenchConfigurationView {
  const cost = asObject(summary["cost"]);
  const reported = asCount(cost["reported"]);
  const notRunReason = asText(summary["notRunReason"]);
  const view: BenchConfigurationView = {
    name: asText(summary["configuration"]) ?? "—",
    overrides: overridesText(summary["overrides"]),
    trials: asCount(summary["trials"]),
    ran: asCount(summary["ran"]),
    pass: asCount(summary["pass"]),
    fail: asCount(summary["fail"]),
    codePassRate: asNumber(summary["codePassRate"]),
    // The sum of nothing is not zero dollars: a configuration no adapter reported a cost for has
    // no cost at all (docs/measure.md, "The report").
    costUsd: reported === 0 ? null : asNumber(cost["usd"]),
    costReported: reported,
    meanDurationMs: asNumber(summary["meanDurationMs"]),
  };
  if (notRunReason !== undefined) view.notRunReason = notRunReason;
  return view;
}

function runDetail(run: RunFile): BenchRunView {
  const report = run.report ?? {};
  const suite = asObject(report["suite"]);
  const trials = asList(report["trials"]);
  const tasks = asList(report["tasks"]).map((t) => ({
    slug: asText(t["slug"]) ?? "—",
    title: asText(t["title"]) ?? "",
  }));
  const configurations = asList(report["summary"]).map(configurationView);
  const cells: BenchCellView[] = [];
  for (const configuration of configurations) {
    for (const task of tasks) {
      const mine = trials.filter(
        (t) =>
          asText(t["configuration"]) === configuration.name &&
          asText(t["task"]) === task.slug,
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
  const judged = trials.filter(
    (t) => asText(asObject(t["judge"])["label"]) !== undefined,
  );
  const judgeCosts = trials
    .map((t) => asNumber(asObject(asObject(t["judge"])["usage"])["costUsd"]))
    .filter((c): c is number => c !== null);
  const rows: CostPassRow[] = configurations.map((c) => ({
    configuration: c.name,
    costUsd: c.costUsd,
    passRate: c.codePassRate,
    ran: c.ran,
  }));
  const startedAt = run.startedAt;
  const endedAt = asText(report["endedAt"]);
  const judgeModel = asText(report["judgeModel"]);
  const view: BenchRunView = {
    factory: run.dir.ref,
    runId: run.runId,
    suite: {
      slug: asText(suite["slug"]) ?? "—",
      name: asText(suite["name"]) ?? asText(suite["slug"]) ?? "—",
    },
    target: targetText(suite["target"]),
    trialsPerTask: asCount(report["trialsPerTask"]),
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

function measure(ctx: UiContext, url: URL): MeasureResponse {
  const asked = url.searchParams.get("run");
  if (asked !== null && asked !== "" && !isBenchRunId(asked))
    throw new HttpError(
      400,
      `not a benchmark run id: ${JSON.stringify(asked)}`,
    );
  const dirs = factoryDirs(ctx);
  const runs = runFiles(dirs);
  const response: MeasureResponse = {
    now: ctx.nowIso(),
    factories: ctx.home.registered().map((e) => ({ id: e.id, name: e.name })),
    scorers: scorerRows(ctx, dirs),
    runs: runs.map(runRow),
  };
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
