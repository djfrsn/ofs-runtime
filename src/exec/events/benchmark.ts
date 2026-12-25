/**
 * Payloads of the events of a queued benchmark run (`docs/events.md`), written in the benchmark
 * store under the run's own id. The run's plan and its whole state are read from them
 * (`src/measure/bench-run.ts`).
 */
import type { Actor } from "../actor.js";

/** What a benchmark run does, fixed when a person queues it. */
export interface BenchPlan {
  /** What the person calls the run. */
  name: string;
  suite: {
    slug: string;
    name: string;
    /** sha256 of what the suite's manifest held. */
    version: string;
  };
  /** The commit the factory and its suites are read from, and the branch whose head it was. */
  factory: { commit: string; branch?: string };
  configurations: string[];
  /** Task slugs, in the order they are run. */
  tasks: string[];
  /** Trials for each configuration and task. */
  trials: number;
  /** `try-out`: one configuration, one trial for each task. It compares nothing. */
  kind: "comparison" | "try-out";
}

/** One trial of a plan. */
export interface BenchCell {
  configuration: string;
  task: string;
  /** 1-based. */
  trial: number;
}

/** How a run ended. */
export type BenchRunEnd = "succeeded" | "failed" | "cancelled";

/** How a run stands. */
export type BenchRunStatus = "queued" | "running" | "cancelling" | BenchRunEnd;

export interface BenchRunPayloadMap {
  /** A person queued the run. */
  "bench.run.queued": BenchPlan & { actor?: Actor };
  /** A person puts the run's trials ahead of the tasks that wait. */
  "bench.run.hurried": { actor?: Actor };
  /** A person cancelled the run: no further trial starts. */
  "bench.run.cancelled": { actor?: Actor };
  /** The runner starts a trial; `index` names its files and is never used twice. */
  "bench.run.trial.started": BenchCell & { index: number };
  /** A trial ended. `cut`: it was stopped before its end, so its cell is run again. */
  "bench.run.trial.ended": BenchCell & {
    index: number;
    outcome: string;
    /** False when nothing was measured. */
    ran: boolean;
    cut?: true;
    reason?: string;
    durationMs?: number;
    costUsd?: number;
  };
  /** The run cannot go on now and tries again by itself. */
  "bench.run.waiting": {
    reason: string;
    /** The agent at its usage limit the run waits for (`AgentDriver.limitKey`). */
    agent?: string;
    /** The configuration whose trial finds out whether the limit is over. */
    configuration?: string;
  };
  /** The run is over. */
  "bench.run.ended": { state: BenchRunEnd; reason?: string };
}
