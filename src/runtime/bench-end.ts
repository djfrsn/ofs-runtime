/** What a queued benchmark run writes down when a trial, a late verdict or the run itself ends, or no trial can start. */
import { newEvent, type PayloadMap } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import type { BenchAttempt, BenchRunState } from "../measure/bench-run.js";
import { notRun, type BenchWork } from "../measure/bench-work.js";
import type { TrialRecord } from "../measure/report.js";
import { keptRecord } from "../measure/trial-keep.js";

function endOf(
  index: number,
  record: TrialRecord,
): PayloadMap["bench.run.trial.ended"] {
  const { configuration, task, trial, outcome, ran } = record;
  const ended: PayloadMap["bench.run.trial.ended"] = {
    configuration,
    task,
    trial,
    index,
    outcome,
    ran,
  };
  if (record.timedOut === true) ended.timedOut = true;
  if (record.cut === true) ended.cut = true;
  if (record.reason !== undefined) ended.reason = record.reason;
  if (record.durationMs !== undefined) ended.durationMs = record.durationMs;
  if (record.usage.costUsd !== undefined) ended.costUsd = record.usage.costUsd;
  if (record.costUnknown === true) ended.costUnknown = true;
  const { limitedBy } = record.judge;
  if (limitedBy !== undefined) ended.judgeLimitedBy = limitedBy;
  return ended;
}

/** What the log says at the end of a trial: how it ended, and what the run waits for. */
export function eventsOfEnd(index: number, record: TrialRecord) {
  const ended = newEvent("bench.run.trial.ended", endOf(index, record));
  const { limitedAgent: agent, configuration, reason = "", judge } = record;
  if (agent !== undefined) {
    const waiting = { reason, agent, configuration };
    return [ended, newEvent("bench.run.waiting", waiting)];
  }
  if (judge.limitedBy === undefined) return [ended];
  // No agent in it: the trials of the run do not wait for the judge's.
  const verdict = `the verdict on ${record.task}: ${judge.notRun ?? ""}`;
  return [ended, newEvent("bench.run.waiting", { reason: verdict })];
}

/** The verdict a finished trial got late; undefined when the judge is still at its limit. */
export async function judgedAgain(
  work: BenchWork,
  runDir: string,
  { index, configuration, task, trial }: BenchAttempt,
): Promise<PayloadMap["bench.run.trial.judged"] | undefined> {
  const judged: PayloadMap["bench.run.trial.judged"] = {
    configuration,
    task,
    trial,
    index,
  };
  const record = keptRecord(runDir, index);
  if (record === undefined) {
    judged.notRun = "the record of the trial cannot be read";
    return judged;
  }
  if (!(await work.judgeAgain(record, index))) return undefined;
  const { graded, notRun: reason } = record.judge;
  if (graded === true) judged.graded = true;
  if (reason !== undefined) judged.notRun = reason;
  return judged;
}

/** Writes the report of what ran, and says how the run ended. */
export function finishRun(
  work: BenchWork,
  runDir: string,
  { plan, ...state }: BenchRunState,
) {
  const ran = state.attempts.map(
    ({ index, startedAt: _at, ended, ...cell }) =>
      keptRecord(runDir, index) ??
      notRun(
        cell,
        `the record of the trial cannot be read: it ended as ${ended?.outcome ?? "unknown"}`,
      ),
  );
  const never = state.trials.filter((trial) => trial.attempt === undefined);
  const { report, files } = work.finish(
    [
      ...ran,
      ...never.map((cell) => notRun(cell, "the run was cancelled before it")),
    ],
    {
      trials: plan.trials,
      startedAt: state.startedAt ?? state.queuedAt,
      run: {
        name: plan.name,
        kind: plan.kind,
        factory: plan.factory,
        ...(plan.leftOut !== undefined && { leftOut: plan.leftOut }),
        missing: state.trials.filter((t) => t.state !== "ended").length,
        cancelled: state.status === "cancelling",
      },
    },
  );
  const ended: PayloadMap["bench.run.ended"] = {
    state: report.run?.state ?? "succeeded",
  };
  const refused = report.summary.find((s) => s.notRunReason !== undefined);
  if (ended.state === "failed" && refused !== undefined)
    ended.reason = `configuration ${refused.configuration} did not run: ${refused.notRunReason ?? ""}`;
  return { ended, markdown: files?.markdown };
}

/**
 * Has the run's log say, once, why none of the trials and verdicts it still has to do can start.
 * False when it says so already, or nothing of the run is left to start.
 */
export function noteWaiting(
  store: Store,
  { runId, status, trials, attempts, waiting }: BenchRunState,
  reason: string,
): boolean {
  const isOpen =
    trials.some(({ state }) => state === "waiting") ||
    attempts.some(({ judgeWaitsFor }) => judgeWaitsFor !== undefined);
  if (status === "cancelling" || !isOpen || waiting?.reason === reason)
    return false;
  store.append(runId, [newEvent("bench.run.waiting", { reason })], { runId });
  return true;
}
