/** What a benchmark report says of its trials after the tables: judge usage, lost costs and errors. */
import type { TrialRecord } from "./report.js";

export function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

function judgeUsageLines(trials: readonly TrialRecord[]): string[] {
  const verdicts = trials.filter((t) => t.judge.usage !== undefined);
  if (verdicts.length === 0) return [];
  const judgeCost = verdicts.filter(
    (t) => t.judge.usage?.costUsd !== undefined,
  );
  const usd = judgeCost.reduce((a, t) => a + (t.judge.usage?.costUsd ?? 0), 0);
  return [
    `Judge usage (not included in the figures above): ${verdicts.length} verdict(s), cost ${judgeCost.length === 0 ? "not reported" : `${usd.toFixed(4)} USD`}.`,
    "",
  ];
}

/** The trials whose cost was lost: no figure of the report holds it. */
function lostCostLines(trials: readonly TrialRecord[]): string[] {
  const lost = trials.filter((t) => t.costUnknown === true);
  if (lost.length === 0) return [];
  return [
    `**Cost not known**: the runner was gone before ${lost.length} trial(s) ended, and what they cost is in no figure above: ${lost.map((t) => `${cell(t.configuration)} / ${cell(t.task)} #${t.trial}`).join(", ")}.`,
    "",
  ];
}

function errorLines(trials: readonly TrialRecord[]): string[] {
  const errors = trials.filter((t) => t.errors.length > 0);
  if (errors.length === 0) return [];
  return [
    "## Errors",
    "",
    ...errors.map(
      (t) =>
        `- ${t.configuration} / ${t.task} #${t.trial}: ${t.errors.map(cell).join("; ")}`,
    ),
    "",
  ];
}

/** The report's last lines. */
export const closingLines = (trials: readonly TrialRecord[]): string[] => [
  ...judgeUsageLines(trials),
  ...lostCostLines(trials),
  ...errorLines(trials),
];
