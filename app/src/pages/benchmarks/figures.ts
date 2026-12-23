/** What the Benchmarks page works out of a run: nothing the report's numbers do not hold. */
import type { HeatRow } from "../../kit/heatmap.tsx";
import type { RunData, TrialData } from "./reads.ts";

/** A share as a whole number of percent. */
export const percentOf = (share: number) => Math.round(share * 100);

/** Seconds, to one decimal; null stays null. */
export const secondsOf = (ms: number | null) =>
  ms === null ? null : Math.round(ms / 100) / 10;

/** From one time to another in seconds; null when either is missing or no time. */
export function secondsBetween(
  from: string | undefined,
  to: string | undefined,
): number | null {
  const ms = Date.parse(to ?? "") - Date.parse(from ?? "");
  return Number.isNaN(ms) ? null : secondsOf(ms);
}

/** The share of a cell's trials that passed, of those a check decided; null when none was. */
export function passShare(trials: readonly TrialData[]): number | null {
  const pass = trials.filter(({ outcome }) => outcome === "pass").length;
  const fail = trials.filter(({ outcome }) => outcome === "fail").length;
  return pass + fail === 0 ? null : pass / (pass + fail);
}

/** A row for each task, a column for each configuration: the share of trials that passed. */
export const heatRows = (run: RunData): HeatRow[] =>
  run.tasks.map(({ slug }) => ({
    label: slug,
    values: run.configurations.map(({ name }) =>
      passShare(
        run.cells.find(
          (cell) => cell.configuration === name && cell.task === slug,
        )?.trials ?? [],
      ),
    ),
  }));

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
  const safe =
    typeof value === "string" && /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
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
    ]),
  );
  return [TRIAL_COLUMNS, ...lines]
    .map((line) => `${line.map(csvCell).join(",")}\r\n`)
    .join("");
}
