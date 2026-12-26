import type { Actor } from "../exec/actor.js";
import type {
  BenchCell,
  BenchPlan,
  BenchRunStatus,
} from "../exec/events/benchmark.js";
import type { OfsEvent, PayloadMap } from "../exec/events.js";
import type { Store } from "../exec/store.js";

/**
 * The state of a queued benchmark run, read from its events in the benchmark store
 * (`src/exec/events/benchmark.ts`). Nothing else holds it, so a runner that starts again, the
 * command line and the control room all see the same run. Reads only.
 */

/** One attempt at a trial. `index` names its files in the run's folder. */
export interface BenchAttempt extends BenchCell {
  index: number;
  startedAt: string;
  /** Absent while it runs, and after a runner was killed. */
  ended?: PayloadMap["bench.run.trial.ended"] & { at: string };
  /** The agent at whose usage limit the judge's turn was: the trial still waits for its verdict. */
  judgeWaitsFor?: string;
}

/** One trial of the plan: its last attempt, when there is one. */
export interface BenchTrialState extends BenchCell {
  state: "waiting" | "running" | "ended";
  attempt?: BenchAttempt;
}

export interface BenchRunState {
  runId: string;
  plan: BenchPlan;
  status: BenchRunStatus;
  /** Its trials go ahead of the tasks that wait. */
  now: boolean;
  queuedAt: string;
  queuedBy?: Actor;
  /** When its first trial started. */
  startedAt?: string;
  endedAt?: string;
  /** When a person cancelled it, and who, where the log says. */
  cancelled?: { at: string; by?: Actor };
  /** Why it ended as it did. */
  reason?: string;
  /** Why it does not go on at the moment. */
  waiting?: PayloadMap["bench.run.waiting"];
  /** The agent whose usage limit last cut a trial. Whether the limit still stands is the machine's to say. */
  limit?: { agent: string; configuration: string };
  /** Every trial of the plan, by task, then trial, then configuration: the order they start in. */
  trials: BenchTrialState[];
  /** Every attempt, in the order they started; the cut ones too. */
  attempts: BenchAttempt[];
  /** What the attempts that ended reported; null when none reported a cost. */
  costUsd: number | null;
  /** Attempts whose cost was lost with the runner that ran them; it is not in `costUsd`. */
  costUnknown: number;
}

/** Names one trial of a plan. */
export const cellKey = ({ configuration, task, trial }: BenchCell): string =>
  JSON.stringify([configuration, task, trial]);

/** The trials of a plan, the configurations of one task and trial number beside each other. */
const cellsOf = (plan: BenchPlan): BenchCell[] =>
  plan.tasks.flatMap((task) =>
    Array.from({ length: plan.trials }, (_, i) => i + 1).flatMap((trial) =>
      plan.configurations.map((configuration) => ({
        configuration,
        task,
        trial,
      })),
    ),
  );

/** The attempts of the run, each with its end. */
function attemptsOf(events: readonly OfsEvent[]): BenchAttempt[] {
  const attempts = new Map<number, BenchAttempt>();
  for (const event of events) {
    if (event.type === "bench.run.trial.started")
      attempts.set(event.payload.index, {
        ...event.payload,
        startedAt: event.time,
      });
    if (event.type === "bench.run.trial.judged")
      delete attempts.get(event.payload.index)?.judgeWaitsFor;
    if (event.type !== "bench.run.trial.ended") continue;
    const attempt = attempts.get(event.payload.index);
    if (attempt === undefined) continue;
    attempt.ended = { ...event.payload, at: event.time };
    const { judgeLimitedBy } = event.payload;
    if (judgeLimitedBy !== undefined) attempt.judgeWaitsFor = judgeLimitedBy;
  }
  return [...attempts.values()];
}

/** A cut attempt leaves its trial waiting. */
function trialState(
  cell: BenchCell,
  attempt: BenchAttempt | undefined,
): BenchTrialState {
  if (attempt === undefined) return { ...cell, state: "waiting" };
  if (attempt.ended === undefined)
    return { ...cell, state: "running", attempt };
  const state = attempt.ended.cut === true ? "waiting" : "ended";
  return { ...cell, state, attempt };
}

function costOf(attempts: readonly BenchAttempt[]): number | null {
  const costs = attempts
    .map(({ ended }) => ended?.costUsd)
    .filter((cost) => cost !== undefined);
  return costs.length === 0 ? null : costs.reduce((sum, usd) => sum + usd, 0);
}

function limitIn(events: readonly OfsEvent[]): BenchRunState["limit"] {
  for (const event of events.toReversed()) {
    if (event.type !== "bench.run.waiting") continue;
    const { agent, configuration } = event.payload;
    if (agent !== undefined && configuration !== undefined)
      return { agent, configuration };
  }
  return undefined;
}

/**
 * What the run's last word on waiting is: a trial that started since ended the wait, and a verdict
 * that came since ended one that was not for a trial's agent.
 */
function waitingIn(
  events: readonly OfsEvent[],
): PayloadMap["bench.run.waiting"] | undefined {
  let judged = false;
  for (const event of events.toReversed()) {
    if (event.type === "bench.run.trial.started") return undefined;
    if (event.type === "bench.run.trial.judged") judged = true;
    if (event.type !== "bench.run.waiting") continue;
    if (!judged || event.payload.agent !== undefined) return event.payload;
  }
  return undefined;
}

function cancelledIn(events: readonly OfsEvent[]): BenchRunState["cancelled"] {
  const event = events.find((e) => e.type === "bench.run.cancelled");
  if (event?.type !== "bench.run.cancelled") return undefined;
  const { actor } = event.payload;
  return { at: event.time, ...(actor !== undefined && { by: actor }) };
}

/** The run with this id; undefined when nobody queued one. */
export function readBenchRun(
  store: Store,
  runId: string,
): BenchRunState | undefined {
  const events = store.events(runId);
  const queued = events.find((e) => e.type === "bench.run.queued");
  if (queued?.type !== "bench.run.queued") return undefined;
  const { actor, ...plan } = queued.payload;
  const attempts = attemptsOf(events);
  const latest = new Map(attempts.map((a) => [cellKey(a), a]));
  const trials = cellsOf(plan).map((cell) =>
    trialState(cell, latest.get(cellKey(cell))),
  );
  const cancelled = cancelledIn(events);
  const run: BenchRunState = {
    runId,
    plan,
    status:
      cancelled !== undefined
        ? "cancelling"
        : attempts.length === 0
          ? "queued"
          : "running",
    now: events.some((e) => e.type === "bench.run.hurried"),
    queuedAt: queued.time,
    trials,
    attempts,
    costUsd: costOf(attempts),
    costUnknown: attempts.filter(({ ended }) => ended?.costUnknown).length,
  };
  if (actor !== undefined) run.queuedBy = actor;
  if (cancelled !== undefined) run.cancelled = cancelled;
  if (attempts[0] !== undefined) run.startedAt = attempts[0].startedAt;
  const ended = events.findLast((e) => e.type === "bench.run.ended");
  if (ended?.type === "bench.run.ended") {
    run.status = ended.payload.state;
    run.endedAt = ended.time;
    if (ended.payload.reason !== undefined) run.reason = ended.payload.reason;
    return run;
  }
  const waiting = waitingIn(events);
  if (waiting !== undefined && cancelled === undefined) run.waiting = waiting;
  const limit = limitIn(events);
  if (limit !== undefined) run.limit = limit;
  return run;
}

/** Whether the run is over: nothing of it is started any more. */
export const hasEnded = ({ status }: BenchRunState): boolean =>
  status === "succeeded" || status === "failed" || status === "cancelled";

/** The runs queued after `afterSeq` of the store's log, oldest first. */
export function queuedAfter(
  store: Store,
  afterSeq: number,
): { runId: string; seq: number }[] {
  return Array.from(
    store.rawEvents({ afterSeq, types: ["bench.run.queued"] }),
    ({ taskId, seq }) => ({ runId: taskId, seq }),
  );
}
