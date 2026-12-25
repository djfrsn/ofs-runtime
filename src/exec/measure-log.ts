import type { BenchCell } from "./events/benchmark.js";
import type { OfsEvent } from "./events.js";

/** The lines of `ofs log` for scores and benchmarks. */

const targetText = (t: { kind: string; name?: string }): string =>
  t.name !== undefined ? `${t.kind} ${t.name}` : t.kind;

/** Scores and benchmarks. */
export function describeMeasureEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "score.rejected":
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)}: judge answer rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`;
    case "score.recorded":
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)}: ${e.payload.label} (${e.payload.score}, ${e.payload.passed ? "pass" : "fail"}${e.payload.validated ? "" : ", unvalidated"})`;
    case "score.failed":
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)} failed: ${e.payload.reason}`;
    case "bench.setup.ran":
      return `benchmark setup step ${e.payload.step} (${e.payload.copy} copy): ${e.payload.result}`;
    case "bench.check.ran":
      return `benchmark check ${e.payload.name}: ${e.payload.passed ? "passed" : e.payload.timedOut ? "timed out" : `failed (exit ${e.payload.exitCode ?? "none"})`}`;
    case "bench.trial.ended":
      return `benchmark trial ${e.payload.configuration}/${e.payload.task}#${e.payload.trial}: ${e.payload.outcome}${e.payload.reason ? ` (${e.payload.reason})` : ""}`;
    default:
      return describeBenchRunEvent(e);
  }
}

/** The events of a queued benchmark run, which only the benchmark store holds. */
function describeBenchRunEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "bench.run.queued":
      return `benchmark run ${e.payload.name} queued: ${e.payload.configurations.length} x ${e.payload.tasks.length} x ${e.payload.trials} trials of ${e.payload.suite.slug}`;
    case "bench.run.hurried":
      return "benchmark run goes ahead of the tasks that wait";
    case "bench.run.cancelled":
      return "benchmark run cancelled: no further trial starts";
    case "bench.run.trial.started":
      return `benchmark trial ${cellText(e.payload)} started as trial-${e.payload.index}`;
    case "bench.run.trial.ended":
      return `benchmark trial ${cellText(e.payload)} ${e.payload.cut ? "cut, to be run again" : `ended: ${e.payload.outcome}`}${e.payload.reason ? ` (${e.payload.reason})` : ""}`;
    case "bench.run.waiting":
      return `benchmark run waits: ${e.payload.reason}`;
    case "bench.run.ended":
      return `benchmark run ${e.payload.state}${e.payload.reason ? `: ${e.payload.reason}` : ""}`;
    default:
      return undefined;
  }
}

const cellText = (cell: BenchCell): string =>
  `${cell.configuration}/${cell.task}#${cell.trial}`;
