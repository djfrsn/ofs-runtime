import type { BenchPlan, BenchRunEnd } from "../exec/events/benchmark.js";
import type { BenchTarget, WorkerOverride } from "./suite.js";
import { leftOutLines } from "./left-out.js";
import { cell, closingLines } from "./report-notes.js";
import type { TrialFacts } from "./trial-facts.js";
import type { FinalRepoState } from "./trial-workspace.js";
import { verdictLines } from "./verdict-markdown.js";
import type { BenchVerdict } from "./verdict-types.js";

/** Benchmark reports: the record of every trial and a comparison of the configurations. */

/**
 * - `pass` / `fail`: the task's code checks (exit codes) decided. Also a `fail`: a trial stopped at
 *   its time limit, and one whose change the factory's setup does not succeed on.
 * - `judge-only`: the task has no code checks; only the judge's verdict exists, which is not shown.
 * - `needs_human`: a gate opened that the task file has no scripted answer for.
 * - `error`: the trial could not be set up, the run broke (driver error, ...), or the agent
 *   measured nothing because the provider or the configuration refused (`ran` is false then).
 * - `not-run`: the combination was filtered out, the trial was cut (`cut`), or the run was cancelled
 *   before it.
 */
type TrialOutcome =
  | "pass"
  | "fail"
  | "judge-only"
  | "needs_human"
  | "error"
  | "not-run";

export interface CheckResult {
  name: string;
  command: string;
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  /** The last lines of the output. */
  outputTail: string;
}

export interface JudgeResult {
  /**
   * True when it gave a verdict; absent when it did not run or gave none. What it said is in the
   * benchmark store's log alone: this judge is never validated, so no report shows its grade.
   */
  graded?: true;
  model?: string;
  /** Always false: the built-in correctness judge has no agreement record. */
  validated: false;
  /** Why the judge did not run or gave no verdict. */
  notRun?: string;
  /** The judge's agent was at its usage limit (`AgentDriver.limitKey`): asked again when it is over. */
  limitedBy?: string;
  usage?: UsageTotals;
}

/** What the agent's turns of a trial did; the evidence behind "the configuration did not run". */
export interface TrialWork {
  /** Agent turns (judge turns excluded). */
  turns: number;
  /** Tool calls the adapter reported over those turns. */
  toolCalls: number;
  /** True when a turn ended with a readable `ofs-result` block. */
  result: boolean;
  /** True when a repository of the workspace changed. */
  changed: boolean;
  /** The adapter's error signals, one per turn that carried one (a stop reason, an error reply). */
  signals: string[];
  /** Mean duration of the agent turns in ms. */
  meanTurnMs?: number;
}

export interface UsageTotals {
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}

export interface TrialRecord extends TrialFacts {
  configuration: string;
  task: string;
  /** 1-based. */
  trial: number;
  outcome: TrialOutcome;
  /** Why the outcome is what it is (setup error, failed checks, open gate, filter, ...). */
  reason?: string;
  /** False when nothing was measured (setup error, filtered, a configuration that could not run). */
  ran: boolean;
  /** Stopped before its end, by the runner's or a usage limit's: the same trial was run again. */
  cut?: true;
  /** The agent whose usage limit cut the trial (`AgentDriver.limitKey`). */
  limitedAgent?: string;
  /** What the agent's turns did, for a trial whose run finished (completed or failed). */
  work?: TrialWork;
  /** The trial's task id in the benchmark store. */
  taskId?: string;
  /** The task status the run ended with. */
  runStatus?: string;
  checks: CheckResult[];
  judge: JudgeResult;
  /** What the run's `quality` scorer gave it, from 0 to 1; absent when it gave none. */
  grade?: number;
  /** The agent run only (not the setup, the checks or the judge). */
  durationMs?: number;
  /** Agent turns (judge turns excluded). */
  turns: number;
  /** Agent usage; absent fields were not reported by the adapter. */
  usage: UsageTotals;
  /** The trial's agent may have cost something, and the runner that ran it was gone before it said so. */
  costUnknown?: true;
  repos: FinalRepoState[];
  gateAnswers: Array<{ stage: string; gate: string; answer: string }>;
  /** The gate a `needs_human` trial stopped at. */
  openGate?: { stage: string; gate: string };
  errors: string[];
}

export interface ConfigurationSummary {
  configuration: string;
  overrides: WorkerOverride[];
  trials: number;
  ran: number;
  pass: number;
  fail: number;
  judgeOnly: number;
  needsHuman: number;
  error: number;
  notRun: number;
  /** Set when no trial of this configuration ran and at least one was an error: why it did not run. */
  notRunReason?: string;
  /** pass / (pass + fail), so without the trials that never started. Null when there is neither. */
  codePassRate: number | null;
  /** Trials the judge gave a verdict on. The verdicts are of an unvalidated judge: not shown. */
  judge: { judged: number; validated: false };
  /** Over trials that ran. Null when none ran. */
  meanDurationMs: number | null;
  /** Sums over the trials that reported them; `reported` counts those trials. */
  tokens: { input: number; output: number; reported: number };
  cost: { usd: number; reported: number };
}

/** What the report says of the queued run it is of. */
export interface BenchRunFacts {
  name: string;
  kind: BenchPlan["kind"];
  /** The commit the factory was read from. */
  factory: BenchPlan["factory"];
  state: BenchRunEnd;
  /** Trials of the plan that never ran to their end. */
  missing: number;
  /** Tasks the comparison left out when it was queued. */
  leftOut?: BenchPlan["leftOut"];
}

export interface BenchReport {
  schemaVersion: 1;
  runId: string;
  factory: string;
  suite: { slug: string; name: string; target: BenchTarget };
  trialsPerTask: number;
  startedAt: string;
  endedAt: string;
  /** Benchmark trials are tasks in this separate store, never in the factory's own task list. */
  store: string;
  judgeModel?: string;
  configurations: Array<{
    name: string;
    overrides: WorkerOverride[];
    selected: boolean;
  }>;
  tasks: Array<{
    slug: string;
    title: string;
    selected: boolean;
    checks: number;
  }>;
  trials: TrialRecord[];
  summary: ConfigurationSummary[];
  /** The queued run this is the report of. Absent when a caller ran the suite in its own process. */
  run?: BenchRunFacts;
  /**
   * The scorer the trials' `grade` is of, there only when it is validated. No run writes one yet: a
   * benchmark's one judge is built in and is never validated.
   */
  quality?: { scorer: string; adapter: string; model: string };
  /** What follows from the numbers (`verdict.ts`). Absent in a report of an earlier version. */
  verdict?: BenchVerdict;
}

export function summarize(
  configurations: BenchReport["configurations"],
  trials: readonly TrialRecord[],
): ConfigurationSummary[] {
  return configurations.map((c) => {
    const mine = trials.filter((t) => t.configuration === c.name);
    const count = (o: TrialOutcome): number =>
      mine.filter((t) => t.outcome === o).length;
    const pass = count("pass");
    const fail = count("fail");
    const judged = mine.filter((t) => t.judge.graded === true);
    const ran = mine.filter((t) => t.ran);
    const durations = ran
      .map((t) => t.durationMs)
      .filter((d): d is number => d !== undefined);
    const tokenTrials = ran.filter(
      (t) =>
        t.usage.inputTokens !== undefined || t.usage.outputTokens !== undefined,
    );
    const costTrials = ran.filter((t) => t.usage.costUsd !== undefined);
    const errors = mine.filter((t) => t.outcome === "error");
    // Nothing of this configuration ran, and it was not only the filters: say why, once.
    const notRunReason =
      ran.length === 0 && errors.length > 0
        ? (errors[0]?.reason ?? "the trials ended with an error")
        : undefined;
    const counts = {
      configuration: c.name,
      overrides: c.overrides,
      trials: mine.length,
      ran: ran.length,
      pass,
      fail,
      judgeOnly: count("judge-only"),
      needsHuman: count("needs_human"),
      error: count("error"),
      notRun: count("not-run"),
    };
    const figures = {
      codePassRate: pass + fail === 0 ? null : pass / (pass + fail),
      judge: { judged: judged.length, validated: false },
      meanDurationMs:
        durations.length === 0
          ? null
          : durations.reduce((a, b) => a + b, 0) / durations.length,
      tokens: {
        input: tokenTrials.reduce((a, t) => a + (t.usage.inputTokens ?? 0), 0),
        output: tokenTrials.reduce(
          (a, t) => a + (t.usage.outputTokens ?? 0),
          0,
        ),
        reported: tokenTrials.length,
      },
      cost: {
        usd: costTrials.reduce((a, t) => a + (t.usage.costUsd ?? 0), 0),
        reported: costTrials.length,
      },
    } satisfies Partial<ConfigurationSummary>;
    // `notRunReason` sits between the counts and the figures in the written record.
    return notRunReason === undefined
      ? { ...counts, ...figures }
      : { ...counts, notRunReason, ...figures };
  });
}

// ---------------------------------------------------------------------------
// Markdown
// ---------------------------------------------------------------------------

const pct = (rate: number | null): string =>
  rate === null ? "n/a" : `${Math.round(rate * 100)}%`;

function ratio(num: number, den: number, rate: number | null): string {
  return den === 0 ? "n/a" : `${num}/${den} (${pct(rate)})`;
}

function seconds(ms: number | null | undefined): string {
  return ms === null || ms === undefined
    ? "n/a"
    : `${(ms / 1000).toFixed(1)} s`;
}

function tokens(s: ConfigurationSummary): string {
  if (s.tokens.reported === 0) return "not reported";
  const partial =
    s.tokens.reported < s.ran
      ? ` (${s.tokens.reported} of ${s.ran} trials)`
      : "";
  return `${s.tokens.input.toLocaleString("en-US")} / ${s.tokens.output.toLocaleString("en-US")}${partial}`;
}

function cost(s: ConfigurationSummary): string {
  if (s.cost.reported === 0) return "not reported";
  const partial =
    s.cost.reported < s.ran ? ` (${s.cost.reported} of ${s.ran} trials)` : "";
  return `${s.cost.usd.toFixed(4)}${partial}`;
}

function targetText(t: BenchTarget): string {
  return t.kind === "worker"
    ? `worker \`${t.worker}\``
    : t.kind === "stage"
      ? `stage \`${t.stage}\``
      : "the whole task (scopeMode: task)";
}

function overridesText(overrides: WorkerOverride[]): string {
  if (overrides.length === 0) return "factory as declared";
  return overrides
    .map(
      (o) =>
        `${o.worker}: ${o.model ?? `${String(o.harness?.["type"] ?? "(inherited type)")} ${String(o.harness?.["model"] ?? "")}`.trim()}`,
    )
    .join("; ");
}

function outcomeText(t: TrialRecord): string {
  if (t.outcome === "not-run") return `not run (${t.reason ?? "filtered"})`;
  if (t.outcome === "error" && !t.ran)
    return `error, not run (${t.reason ?? ""})`;
  if (t.outcome === "error") return `error (${t.reason ?? ""})`;
  if (t.outcome === "needs_human") return `needs_human (${t.reason ?? ""})`;
  return t.outcome;
}

function checksText(t: TrialRecord): string {
  if (!t.ran || t.checks.length === 0)
    return t.ran && t.outcome !== "needs_human" && t.outcome !== "error"
      ? "none"
      : "-";
  return t.checks
    .map(
      (c) =>
        `${c.name}: ${c.passed ? "pass" : c.timedOut ? "timeout" : `fail (exit ${c.exitCode ?? "none"})`}`,
    )
    .join(", ");
}

function judgeText(t: TrialRecord): string {
  if (t.judge.graded === true) return "graded, hidden";
  return t.judge.notRun !== undefined ? `not run (${t.judge.notRun})` : "-";
}

function usageText(t: TrialRecord): string {
  if (!t.ran) return "-";
  const tok =
    t.usage.inputTokens !== undefined || t.usage.outputTokens !== undefined
      ? `${(t.usage.inputTokens ?? 0).toLocaleString("en-US")} / ${(t.usage.outputTokens ?? 0).toLocaleString("en-US")}`
      : "n/a";
  return tok;
}

function configurationRow(s: ConfigurationSummary): string {
  const other = [
    s.judgeOnly && `${s.judgeOnly} judge-only`,
    s.needsHuman && `${s.needsHuman} needs_human`,
    s.error && `${s.error} error`,
    s.notRun && `${s.notRun} not run`,
  ]
    .filter(Boolean)
    .join(", ");
  const code =
    s.notRunReason !== undefined
      ? "not run"
      : ratio(s.pass, s.pass + s.fail, s.codePassRate);
  return `| ${cell(s.configuration)} | ${cell(overridesText(s.overrides))} | ${code} | ${s.judge.judged} | ${seconds(s.meanDurationMs)} | ${tokens(s)} | ${cost(s)} | ${other || "-"} |`;
}

/** One line per configuration that did not run, after a blank line; none when every one ran. */
function notRunLines(summary: readonly ConfigurationSummary[]): string[] {
  const lines = summary.flatMap((s) =>
    s.notRunReason === undefined
      ? []
      : [
          `Not run: \`${cell(s.configuration)}\` — ${cell(s.notRunReason)}. Its rows below are not failures of the tasks.`,
        ],
  );
  return lines.length > 0 ? ["", ...lines] : [];
}

function trialCost(t: TrialRecord): string {
  if (t.costUnknown === true) return "not known";
  if (!t.ran) return "-";
  return t.usage.costUsd !== undefined ? t.usage.costUsd.toFixed(4) : "n/a";
}

/** The setup in the agent's copy: its time, or `-` where none ran. */
function setupText(t: TrialRecord): string {
  return t.setup?.durationMs === undefined ? "-" : seconds(t.setup.durationMs);
}

/** What a reader of the outcome has to know beside it. */
function notesText(t: TrialRecord): string {
  const notes: string[] = [];
  if (t.timedOut === true) notes.push(t.reason ?? "out of time");
  if (t.exam?.touched !== undefined)
    notes.push(
      `the change touched files of the exam, whose own version counted: ${t.exam.touched.join(", ")}`,
    );
  for (const { step } of t.setup?.passedOver ?? [])
    notes.push(`setup step ${step} failed and was passed over`);
  if (t.ownPages !== undefined)
    notes.push(
      `the agent opened the repository's own pages: ${t.ownPages.join(", ")}`,
    );
  return notes.join("; ") || "-";
}

function trialRow(t: TrialRecord): string {
  return `| ${cell(t.configuration)} | ${t.trial} | ${cell(outcomeText(t))} | ${cell(checksText(t))} | ${cell(judgeText(t))} | ${t.ran ? seconds(t.durationMs) : "-"} | ${usageText(t)} | ${trialCost(t)} | ${setupText(t)} | ${cell(notesText(t))} |`;
}

function taskLines(
  task: BenchReport["tasks"][number],
  trials: readonly TrialRecord[],
): string[] {
  const lines = [`### ${task.slug}: ${task.title}`, ""];
  if (task.checks === 0)
    lines.push(
      "This task has no code checks: its outcome is `judge-only`.",
      "",
    );
  lines.push(
    "| Configuration | Trial | Outcome | Checks | Judge | Duration | Tokens in / out | Cost (USD) | Setup | Notes |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...trials.filter((x) => x.task === task.slug).map(trialRow),
    "",
  );
  return lines;
}

/** What a reader has to know of the run before its figures: a try-out, or one that is incomplete. */
function runLines({ run }: BenchReport): string[] {
  if (run === undefined) return [];
  const branch =
    run.factory.branch === undefined ? "" : ` (branch ${run.factory.branch})`;
  const lines = [
    "",
    `Run "${cell(run.name)}" of the factory at commit ${run.factory.commit.slice(0, 12)}${branch}.`,
  ];
  if (run.kind === "try-out")
    lines.push(
      "",
      "**Try-out**: one configuration with one trial for each task. It compares nothing and names no winner.",
    );
  if (run.leftOut !== undefined)
    lines.push(
      "",
      "Left out, because they had not passed every check of a task when the run was queued:",
      "",
      ...leftOutLines(run.leftOut).map((line) => `- ${cell(line)}`),
    );
  if (run.missing > 0)
    lines.push(
      "",
      `**Incomplete**: the run was ${run.state}, and ${run.missing} trial(s) of its plan did not run.`,
    );
  return lines;
}

export function renderMarkdown(report: BenchReport): string {
  const lines: string[] = [
    `# Benchmark: ${report.suite.name}`,
    "",
    `Run \`${report.runId}\` of suite \`${report.suite.slug}\` (factory ${report.factory}), target ${targetText(report.suite.target)}, ${report.trialsPerTask} trial(s) per task, ${report.startedAt} to ${report.endedAt}.`,
    ...runLines(report),
    ...verdictLines(report.verdict),
    "",
    "Outcomes come from the code checks of each task (exit codes). An LLM judge also grades each trial against",
    `the task's success criteria${report.judgeModel ? ` (model ${report.judgeModel})` : ""}; it is not validated, so its grades are not shown.`,
    "",
    "## Configurations",
    "",
    "| Configuration | Overrides | Code pass rate | Graded by the judge | Mean duration | Tokens in / out | Cost (USD) | Other outcomes |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.summary.map(configurationRow),
    ...notRunLines(report.summary),
    "",
    "## Tasks",
    "",
    ...report.tasks.flatMap((task) => taskLines(task, report.trials)),
    ...closingLines(report.trials),
  ];
  return lines.join("\n");
}
