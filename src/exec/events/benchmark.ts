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
  /** Tasks a comparison left out, because they had not passed every check of a task, and why. */
  leftOut?: LeftOutTask[];
}

export interface LeftOutTask {
  task: string;
  reason: string;
}

/** A benchmark task at one version of its file and of its exam. A changed one is another. */
interface BenchTaskVersion {
  suite: string;
  task: string;
  /** sha256 of the task's file and of its exam files. */
  version: string;
}

/** The checks of a benchmark task that code decides, on the real change the task was made from. */
export type TaskCheck = "names" | "exam" | "faults";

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
    /** Its agent was stopped at the time limit of a trial. */
    timedOut?: true;
    cut?: true;
    reason?: string;
    durationMs?: number;
    costUsd?: number;
    /** What the trial cost was lost with the runner that ran it. */
    costUnknown?: true;
    /** The judge's agent was at its usage limit (`AgentDriver.limitKey`): the verdict comes later. */
    judgeLimitedBy?: string;
  };
  /** The judge was asked again about a trial whose verdict a usage limit had held up. */
  "bench.run.trial.judged": BenchCell & {
    index: number;
    /** It gave a verdict. What it said is in the trial's `score.recorded` alone: it is not validated. */
    graded?: true;
    /** Why there is no verdict after all. */
    notRun?: string;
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

/** The checks of the tasks themselves (`src/measure/task-state.ts`), under an id for each. */
export interface BenchTaskPayloadMap {
  /** A check began; without its end it was stopped, and is made again. */
  "bench.task.check.started": BenchTaskVersion & {
    check: TaskCheck | "request";
    actor?: Actor;
  };
  "bench.task.checked": BenchTaskVersion & {
    check: TaskCheck;
    passed: boolean;
    /** What is wrong with the task; empty when it passed. */
    problems: string[];
    /** The broken versions of the real change: each is the change without what it did to one file. */
    faults?: {
      /** The files whose fault the exam noticed. */
      noticed: string[];
      /** The files whose fault got through. */
      through: string[];
      /** The files whose fault the factory's setup did not survive, so that no exam ran. */
      notRun: string[];
      /** Files over the most that are tried. */
      leftOut: number;
    };
    actor?: Actor;
  };
  /** A model compared the request with the exam. It decides nothing. */
  "bench.task.read": BenchTaskVersion & {
    /** What the exam asks for and the request does not say. */
    examAsks: string[];
    /** What the request asks for and the exam does not check. */
    requestAsks: string[];
    adapter: string;
    model: string;
    actor?: Actor;
  };
  /** A person decided on what the model listed. */
  "bench.task.decided": BenchTaskVersion & {
    accepted: boolean;
    reason: string;
    actor?: Actor;
  };
}
