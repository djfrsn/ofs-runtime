/** The answer of `GET /api/bench-run` (`bench-runs.ts`): one queued benchmark run. */
import type { Actor } from "../../../exec/actor.js";
import type {
  BenchPlan,
  BenchRunStatus,
} from "../../../exec/events/benchmark.js";
import type { BenchEstimate } from "../../../measure/bench-estimate-types.js";
import type { FactoryRefView } from "../api-types.js";

/** One trial of the plan, with its last attempt when there is one. */
export interface BenchRunTrialView {
  configuration: string;
  task: string;
  /** 1-based. */
  trial: number;
  /** A trial that was cut waits again, and carries what its cut attempt left. */
  state: "waiting" | "running" | "ended";
  startedAt?: string;
  endedAt?: string;
  outcome?: string;
  /** False when nothing was measured. */
  ran?: boolean;
  /** Its agent was stopped at the time limit; absent also in a log of an earlier version. */
  outOfTime?: true;
  durationMs?: number;
  costUsd?: number;
  /** What an attempt of it cost was lost with a killed runner. */
  costUnknown?: true;
  /** It ended, and its verdict waits for the usage limit of the judge's agent. */
  verdictWaits?: true;
  reason?: string;
}

export interface BenchRunResponse {
  factory: FactoryRefView;
  runId: string;
  plan: BenchPlan;
  state: BenchRunStatus;
  /** Its trials go ahead of the tasks that wait. */
  now: boolean;
  queuedAt: string;
  queuedBy?: Actor;
  startedAt?: string;
  endedAt?: string;
  /** When a person cancelled it, and who. */
  cancelled?: { at: string; by?: Actor };
  /** Why it ended as it did. */
  reason?: string;
  /** Why it does not go on at the moment. */
  waiting?: string;
  /** Every trial of the plan, in the order they start. */
  trials: BenchRunTrialView[];
  /** Attempts that were cut and are run again. */
  cut: number;
  /** What the attempts that ended reported, the cut ones too; null when none reported a cost. */
  costUsd: number | null;
  /** Attempts whose cost was lost with a killed runner: it comes on top of `costUsd`. */
  costUnknown: number;
  /** What the trials that are left will take and cost; `onTop` names the configurations without a number. */
  estimate: BenchEstimate;
}
