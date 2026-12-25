/**
 * What the runs of a factory say of one trial, beside the files it keeps: why it never started, and
 * what it cost with the attempts that were cut before it.
 */
import type {
  BenchAttempt,
  BenchRunState,
} from "../../../measure/bench-run.js";
import type { BenchTrialResponse } from "./bench-trial-types.js";

/** Why the run starts no attempt of the trial; undefined for another trial, or when its log does not say. */
export function whyNever(
  state: BenchTrialResponse["state"],
  run: BenchRunState | undefined,
): string | undefined {
  if (state !== "never" || run === undefined) return undefined;
  const { cancelled, reason } = run;
  if (cancelled === undefined) return reason;
  const by = cancelled.by === undefined ? "" : ` by ${cancelled.by.name}`;
  return `the run was cancelled${by} before this trial started`;
}

/** Adds what the attempts before it cost: they were paid for too. One nobody knows makes it a lower bound. */
export function addEarlier(
  answer: BenchTrialResponse,
  earlier: readonly BenchAttempt[],
): void {
  if (earlier.length === 0) return;
  const costs = [...earlier.map(({ ended }) => ended?.costUsd), answer.costUsd];
  const known = costs.filter((cost) => cost !== undefined);
  if (known.length < costs.length) answer.costUnknown = true;
  if (known.length > 0)
    answer.costUsd = known.reduce((sum, usd) => sum + usd, 0);
}
