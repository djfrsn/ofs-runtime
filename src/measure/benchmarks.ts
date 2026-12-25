import type { BenchCell } from "../exec/events/benchmark.js";
import { shortId } from "../exec/ids.js";
import {
  BenchWork,
  type BenchRunResult,
  type BenchWorkOptions,
} from "./bench-work.js";
import type { TrialRecord } from "./report.js";

/**
 * Runs a benchmark suite in this process, one trial after another (SPEC §5.8): every configuration
 * x task x trial, then a comparison report. A run a person queues is driven by the runner instead
 * (`src/runtime/bench-runner.ts`), with the same trials and the same report.
 */

export interface RunBenchmarkOptions extends Omit<BenchWorkOptions, "runId"> {
  /** Trials per configuration and task. Default 1. */
  trials?: number;
  runId?: string;
  onTrial?: (trial: TrialRecord) => void;
}

export async function runBenchmark(
  options: RunBenchmarkOptions,
): Promise<BenchRunResult> {
  const { trials = 1, runId = shortId("b") } = options;
  const work = new BenchWork({ ...options, runId });
  work.checkTrials(trials);
  const startedAt = new Date(work.now()).toISOString();
  const records: TrialRecord[] = [];
  try {
    for (const configuration of work.configurations) {
      for (const cell of cellsOf(configuration, work.tasks, trials)) {
        const record = await work.trial(cell, records.length + 1);
        records.push(record);
        options.onTrial?.(record);
      }
      await work.closeDriver(configuration);
    }
  } finally {
    await work.close();
  }
  return work.finish(records, { trials, startedAt });
}

const cellsOf = (
  configuration: string,
  tasks: readonly string[],
  trials: number,
): BenchCell[] =>
  tasks.flatMap((task) =>
    Array.from({ length: trials }, (_, i) => ({
      configuration,
      task,
      trial: i + 1,
    })),
  );
