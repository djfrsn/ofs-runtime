import type { BenchCell } from "./events/benchmark.js";
import type { OfsEvent } from "./events.js";
import type { HiddenGrade } from "./events/measure.js";

/** The lines of `ofs log` for scores and benchmarks. */

const targetText = (t: { kind: string; name?: string }): string =>
  t.name !== undefined ? `${t.kind} ${t.name}` : t.kind;

/** What is said in the place of a grade: why it is not shown, and what may be known of the scorer. */
const hiddenText = (h: HiddenGrade): string =>
  `the grade is hidden: ${h.why} (${h.graded} graded, ${h.cost}, ${h.labelled} of ${h.needs} labels done)`;

/** Scores. */
function describeScoreEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "score.rejected":
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)}: judge answer rejected (attempt ${e.payload.attempt}): ${e.payload.reason}`;
    case "score.recorded":
      if (e.payload.hidden !== undefined)
        return `score ${e.payload.scorer} on ${targetText(e.payload.target)}: graded; ${hiddenText(e.payload.hidden)}`;
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)}: ${e.payload.label} (${e.payload.score}, ${e.payload.passed ? "pass" : "fail"}${e.payload.validated ? "" : ", unvalidated"})`;
    case "score.repeated": {
      const same = e.payload.same ? "the same label" : "another label";
      const said =
        e.payload.hidden === undefined ? ` (${e.payload.label})` : "";
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)} judged a second time: ${same}${said}`;
    }
    case "score.failed":
      return `score ${e.payload.scorer} on ${targetText(e.payload.target)} failed: ${e.payload.reason}`;
    default:
      return undefined;
  }
}

/** Scores and benchmarks. */
export function describeMeasureEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "bench.setup.ran":
      return `benchmark setup step ${e.payload.step} (${e.payload.copy} copy): ${e.payload.result}`;
    case "bench.check.ran":
      return `benchmark check ${e.payload.name}: ${e.payload.passed ? "passed" : e.payload.timedOut ? "timed out" : `failed (exit ${e.payload.exitCode ?? "none"})`}`;
    case "bench.trial.ended":
      return `benchmark trial ${e.payload.configuration}/${e.payload.task}#${e.payload.trial}: ${e.payload.outcome}${e.payload.reason ? ` (${e.payload.reason})` : ""}`;
    default:
      return describeScoreEvent(e) ?? describeBenchRunEvent(e);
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
    case "bench.run.trial.judged":
      return `benchmark trial ${cellText(e.payload)} judged: ${e.payload.graded ? "graded, hidden" : `no verdict (${e.payload.notRun ?? ""})`}`;
    case "bench.run.waiting":
      return `benchmark run waits: ${e.payload.reason}`;
    case "bench.run.ended":
      return `benchmark run ${e.payload.state}${e.payload.reason ? `: ${e.payload.reason}` : ""}`;
    default:
      return describeTaskCheck(e);
  }
}

/** The checks a benchmark task passes before it counts in a comparison. */
function describeTaskCheck(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "bench.task.check.started":
      return `benchmark task ${taskText(e.payload)}: check ${e.payload.check} started`;
    case "bench.task.checked":
      return `benchmark task ${taskText(e.payload)}: check ${e.payload.check} ${e.payload.passed ? "passed" : `failed: ${e.payload.problems.join("; ")}`}`;
    case "bench.task.read":
      return `benchmark task ${taskText(e.payload)} read by ${e.payload.model}: the exam asks for ${e.payload.examAsks.length} thing(s) the request does not say, and ${e.payload.requestAsks.length} the other way round`;
    case "bench.task.decided":
      return `benchmark task ${taskText(e.payload)} ${e.payload.accepted ? "accepted" : "left out"}: ${e.payload.reason}`;
    default:
      return undefined;
  }
}

const taskText = ({ suite, task }: { suite: string; task: string }): string =>
  `${suite}/${task}`;

const cellText = (cell: BenchCell): string =>
  `${cell.configuration}/${cell.task}#${cell.trial}`;
