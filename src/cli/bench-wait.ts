/** Waiting for a queued benchmark run at a terminal: `ofs bench --wait` and `ofs improve compare`. */
import { hasEnded } from "../measure/bench-run.js";
import { findBenchRun, type BenchRunDetail } from "../runtime/bench-read.js";
import type { Runtime } from "../runtime/runtime.js";
import { sleep } from "../runtime/sleep.js";
import type { CliIO } from "./context.js";

/** What a person has to know when no runner is there to run what is queued. */
export function runnerHint(runtime: Runtime): string {
  return runtime.machine.runtimeProcess()?.alive === true
    ? ""
    : "no runner is running on this machine: ofs start runs the trials\n";
}

/**
 * Follows the run until it is over, a line for each trial that ended. The run does not need this
 * process: it goes on in the runner when the terminal is closed.
 */
export async function followBenchRun(
  runtime: Runtime,
  io: CliIO,
  { entry, run: { runId } }: BenchRunDetail,
): Promise<BenchRunDetail> {
  const told = new Set<number>();
  let waits: string | undefined;
  for (;;) {
    const detail = findBenchRun([entry], runtime.env, runId);
    const { run } = detail;
    for (const { index, configuration, task, trial, ended } of run.attempts) {
      if (ended === undefined || told.has(index)) continue;
      told.add(index);
      const how =
        ended.cut === true ? "cut, counted as not run" : ended.outcome;
      const not = ended.outcome === "error" && !ended.ran ? ", not run" : "";
      const why = ended.reason === undefined ? "" : ` (${ended.reason})`;
      io.stderr(`${configuration} / ${task} #${trial}: ${how}${not}${why}\n`);
    }
    if (run.waiting?.reason !== waits && run.waiting !== undefined)
      io.stderr(`the run waits: ${run.waiting.reason}\n`);
    waits = run.waiting?.reason;
    if (hasEnded(run)) return detail;
    await sleep(runtime.pollMs).done;
  }
}
