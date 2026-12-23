/** What the Benchmarks page works out of a run: nothing the report's numbers do not hold. */
import type { HeatRow } from "../../kit/heatmap.tsx";
import type { RunData, TrialData } from "./reads.ts";

/** From one time to another in seconds; null when either is missing or no time. */
export function secondsBetween(
  from: string | undefined,
  to: string | undefined,
): number | null {
  const ms = Date.parse(to ?? "") - Date.parse(from ?? "");
  return Number.isNaN(ms) ? null : Math.round(ms / 100) / 10;
}

/** The share of a cell's trials that passed, of those a check decided; null when none was. */
export function passShare(trials: readonly TrialData[]): number | null {
  const pass = trials.filter(({ outcome }) => outcome === "pass").length;
  const fail = trials.filter(({ outcome }) => outcome === "fail").length;
  return pass + fail === 0 ? null : pass / (pass + fail);
}

/** The share of trials the judge passed, of those it gave a verdict on; null when it gave none. */
export function judgeShare(trials: readonly TrialData[]): number | null {
  const judged = trials.filter((trial) => trial.judgePassed !== undefined);
  const passed = judged.filter((trial) => trial.judgePassed === true).length;
  return judged.length === 0 ? null : passed / judged.length;
}

type Share = (trials: readonly TrialData[]) => number | null;

/** A row for each task, a column for each configuration: a share of the cell's trials. */
export function heatRows(run: RunData, share: Share = passShare): HeatRow[] {
  const trialsAt = (name: string, slug: string) =>
    run.cells.find((cell) => cell.configuration === name && cell.task === slug)
      ?.trials ?? [];
  return run.tasks.map(({ slug }) => ({
    label: slug,
    values: run.configurations.map(({ name }) => share(trialsAt(name, slug))),
    // A trial whose check ran into its time limit: the number of its cell has the mark of that.
    marked: run.configurations.map(({ name }) =>
      trialsAt(name, slug).some((trial) => trial.timedOut === true),
    ),
  }));
}

/** How many trials had a check that ran into its time limit. */
export const timedOutOf = (trials: readonly TrialData[]) =>
  trials.filter((trial) => trial.timedOut === true).length;

/** Every trial of a configuration. */
export const trialsOf = (run: RunData, configuration: string) =>
  run.cells
    .filter((cell) => cell.configuration === configuration)
    .flatMap((cell) => cell.trials);

/** `2h 14m`, `38m`, `12s`; undefined when either time is missing. */
export function durationWords(
  from: string | undefined,
  to: string | undefined,
): string | undefined {
  const seconds = secondsBetween(from, to);
  if (seconds === null || seconds < 0) return undefined;
  const minutes = Math.round(seconds / 60);
  if (minutes === 0) return `${Math.round(seconds)}s`;
  const hours = Math.floor(minutes / 60);
  const rest = `${minutes % 60}m`;
  return hours === 0 ? rest : `${hours}h ${rest.padStart(3, "0")}`;
}

export interface Counted {
  readonly trials: number;
  readonly ran: number;
  /** Null when no trial reported a cost: that is not a cost of zero. */
  readonly costUsd: number | null;
  readonly costReported: number;
}

export function countsOf({ configurations }: RunData): Counted {
  const reported = configurations.filter(({ costUsd }) => costUsd !== null);
  const sum = (of: "trials" | "ran" | "costReported") =>
    configurations.reduce((total, one) => total + one[of], 0);
  return {
    trials: sum("trials"),
    ran: sum("ran"),
    costUsd:
      reported.length === 0
        ? null
        : reported.reduce((total, { costUsd }) => total + (costUsd ?? 0), 0),
    costReported: sum("costReported"),
  };
}

/** A cell that a spreadsheet would run as a formula is made text; quotes are doubled (RFC 4180). */
function csvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  // A number may begin with a minus; anything else that begins like a formula is made text.
  const formula = /^[=+\-@\t\r]/.test(text) && Number.isNaN(Number(text));
  const safe = formula ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const TRIAL_COLUMNS = [
  "run",
  "suite",
  "configuration",
  "task",
  "trial",
  "outcome",
  "ran",
  "reason",
  "duration_ms",
  "cost_usd",
  "judge",
  "timed_out",
];

/**
 * Every trial of the run, one line each, as the page shows them. A cost or a time that was not
 * recorded is an empty cell, never a zero.
 */
export function trialsCsv(run: RunData): string {
  const lines = run.cells.flatMap(({ configuration, task, trials }) =>
    trials.map((trial) => [
      run.runId,
      run.suite.slug,
      configuration,
      task,
      trial.trial,
      trial.outcome,
      trial.ran,
      trial.reason,
      trial.durationMs,
      trial.costUsd,
      trial.judge,
      trial.timedOut === true ? true : undefined,
    ]),
  );
  return [TRIAL_COLUMNS, ...lines]
    .map((line) => `${line.map(csvCell).join(",")}\r\n`)
    .join("");
}
