/** Reading a benchmark report of an earlier version, which has what its judge said of each trial. */
import type { BenchReport, JudgeResult } from "./report.js";
import { failureWithoutAnswer } from "./trust.js";

/** The report with whether each trial was graded, and not how: its judge is not validated. */
export function withoutGrades(report: BenchReport): BenchReport {
  const trials = report.trials.map((trial) => {
    const { model, notRun, usage, graded } = trial.judge;
    const judge: JudgeResult = { validated: false };
    if (graded === true || "label" in trial.judge) judge.graded = true;
    if (model !== undefined) judge.model = model;
    if (notRun !== undefined) judge.notRun = failureWithoutAnswer(notRun);
    if (usage !== undefined) judge.usage = usage;
    return { ...trial, judge };
  });
  const summary = report.summary.map((one) => ({
    ...one,
    judge: { judged: one.judge.judged, validated: false as const },
  }));
  return { ...report, trials, summary };
}
