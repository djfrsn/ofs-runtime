/**
 * A command stage that asks to be run again later (`x-ofs.run.retry`, docs/execution.md): when
 * the next run is due, which limit ends the waiting, and what the task's failure then says.
 *
 * A wait is this mechanism with a map that retries on everything but success
 * (`exitCodes: { 0: success, default: retry }`): the command runs on an interval until it
 * succeeds (decision 273). The due time is recorded, so a process that starts in the middle
 * of a wait resumes at that time and not a full interval after its own start (decision 274).
 */
import type { RetrySpec } from "./config.js";
import { goesOnAt, limitWaitOf, limitWords } from "./limit-wait.js";
import type { RetryState } from "./position.js";
import type { Store, TaskRecord } from "./store.js";

/** What the runtime knows when one run of the command ended with a code mapped to `retry`. */
export interface RetryAsk {
  spec: RetrySpec;
  /** How many runs the command has had in this visit, this one included (1-based). */
  runs: number;
  /** Clock value at the first start of the command in this visit. */
  firstStartedAt: number;
  /** Clock value now (the store's clock, so a test clock decides). */
  now: number;
  /** The code the run that just ended came back with. */
  exitCode: number | null;
  /** What that run said it waits for (`waitingNote`); undefined when it said nothing. */
  line: string | undefined;
  /** Clock value since which every run has said that same line (`unchangedSince`). */
  unchangedSince: number;
}

/** The next run is due, or the waiting is over and the stage fails. */
export type RetryDecision =
  | { wait: { dueAt: number; runs: number } }
  | { failed: string };

const seconds = (ms: number): string => `${Math.round(ms / 1000)}s`;

/** `exit code 3`, or `exit code none` for a run that came back without one. */
const codeText = (exitCode: number | null): string =>
  `exit code ${exitCode ?? "none"}`;

/**
 * Whether to wait and until when, or which limit ended the waiting. Several limits may be given;
 * the first one reached ends it. `timeoutSeconds` is counted from the first start of the command
 * in this visit: when the next run would start after it, the stage fails instead of waiting.
 * `unchangedSeconds` is held against the time that has passed and not against the next run's:
 * that run may bring a new line, so only a run that still says the same one ends the wait.
 */
export function retryDecision(ask: RetryAsk): RetryDecision {
  const { spec, runs, firstStartedAt, now } = ask;
  const waited = now - firstStartedAt;
  const over = `${runs} run${runs === 1 ? "" : "s"} over ${seconds(waited)}`;
  const last = `the last run ended with ${codeText(ask.exitCode)}${lastLine(ask)}`;
  if (spec.maxRuns !== undefined && runs >= spec.maxRuns) {
    return {
      failed: `stopped waiting after ${over}: x-ofs.run.retry.maxRuns ${spec.maxRuns} is reached; ${last}`,
    };
  }
  const unchanged = now - ask.unchangedSince;
  if (
    spec.unchangedSeconds !== undefined &&
    unchanged >= spec.unchangedSeconds * 1000
  ) {
    return {
      failed: `stopped waiting after ${over}: what the command waits for has not changed for ${seconds(unchanged)}, and x-ofs.run.retry.unchangedSeconds is ${spec.unchangedSeconds}; ${last}`,
    };
  }
  const dueAt = now + retryInterval(spec, runs) * 1000;
  if (
    spec.timeoutSeconds !== undefined &&
    dueAt - firstStartedAt > spec.timeoutSeconds * 1000
  ) {
    return {
      failed: `stopped waiting after ${over}: the next run would start ${seconds(dueAt - firstStartedAt)} after the first one, past x-ofs.run.retry.timeoutSeconds ${spec.timeoutSeconds}; ${last}`,
    };
  }
  return { wait: { dueAt, runs } };
}

/** What the last run said, for a stage whose wait is bounded by it (`unchangedSeconds`). */
function lastLine({ spec, line }: RetryAsk): string {
  if (spec.unchangedSeconds === undefined) return "";
  return line === undefined
    ? " and did not say what it waits for"
    : `; the last line was "${line}"`;
}

/**
 * Since when the runs of a visit have said `line`, which run `runs` said at `now`: the recorded
 * time of the oldest `command.retry_scheduled` after the last one with another line. It is read
 * from the log, so a restart does not start the count again. Every earlier run of the visit left
 * one such event and `ofs retry` counts the runs from one again, so the newest `runs - 1` are
 * the ones to look at.
 */
export function unchangedSince(
  store: Store,
  taskId: string,
  { runs, line, now }: { runs: number; line: string | undefined; now: number },
): number {
  if (runs <= 1) return now;
  const waits = store
    .eventsOf(taskId, ["command.retry_scheduled"])
    .slice(1 - runs);
  const other = waits.findLastIndex((wait) => wait.payload.note !== line);
  const oldest = waits[other + 1];
  return oldest === undefined ? now : Date.parse(oldest.time);
}

/**
 * Seconds from the end of run `runs` of a visit to the next one: `intervalSeconds`, grown by
 * `backoff.factor` with every run and held at `backoff.maxSeconds` (whole seconds).
 */
export function retryInterval(spec: RetrySpec, runs: number): number {
  const { backoff, intervalSeconds } = spec;
  if (backoff === undefined) return intervalSeconds;
  const grown = intervalSeconds * backoff.factor ** Math.max(0, runs - 1);
  return Math.min(backoff.maxSeconds, Math.round(grown));
}

/** The due time the task waits for, when it has not come yet. */
export function waitingFor(
  state: RetryState | undefined,
  now: number,
): number | undefined {
  if (state === undefined || state.dueAt <= now) return undefined;
  return state.dueAt;
}

/**
 * The events that set or clear the due time of a waiting command stage: what `projection.ts`
 * writes into `tasks.retry_due_at`, what `rebuildTaskState` derives from the log alone, and what
 * `ofs verify` compares. A `command.started` ends the wait it was for; an end of the task and a
 * `task.retried` or `task.reopened` leave nothing due.
 */
export const RETRY_DUE_EVENTS: ReadonlySet<string> = new Set([
  "command.retry_scheduled",
  "command.started",
  "task.reopened",
  "task.retried",
  "task.completed",
  "task.failed",
  "task.cancelled",
]);

/**
 * What a task that waits to go on waits for: the limit its agent has reached (`limitWords`), or
 * the next run of its command stage, in the command's own words ("landing: in the merge queue"):
 * the note of its newest `command.retry_scheduled` (830). From the log, and only for a task that
 * waits. Undefined when the task does not wait or the command said nothing.
 */
export function waitingText(
  store: Store,
  task: TaskRecord,
): string | undefined {
  if (task.status !== "waiting_retry") return undefined;
  const limited = limitWaitOf(store, task);
  if (limited !== undefined) return limitWords(store, limited);
  return store.eventsOf(task.id, ["command.retry_scheduled"]).at(-1)?.payload
    .note;
}

/** What the records of a task say of its wait: when it goes on, and what it waits for. */
interface WaitFields {
  retryDueAt?: string;
  waiting?: string;
}

export function waitFields(store: Store, task: TaskRecord): WaitFields {
  const out: WaitFields = {};
  const due = goesOnAt(store, task);
  if (due !== undefined) out.retryDueAt = new Date(due).toISOString();
  const waiting = waitingText(store, task);
  if (waiting !== undefined) out.waiting = waiting;
  return out;
}
