/**
 * The turn that is running at the moment a report of where a task's time went is made
 * (`ofs show <task> --times`, 394).
 *
 * A turn's events are written when its step ends, so for a turn that has run for forty minutes
 * the log alone says only that it started. The runner's own process records the turn and the
 * tool calls it has reported so far in the store (`LiveTurnRecord`), outside the log, and the
 * process that makes the report reads it.
 *
 * A record is only a *running* turn while the runner that wrote it still holds the task's lease:
 * a runner that was killed in the middle of a turn leaves its record behind, and its lease
 * expires without a heartbeat (`Store.acquireLease`), so that turn is reported as every turn
 * that did not return is, and never as running for ever.
 */
import type { LiveThought } from "../model/conversation.js";
import type { ToolCallRecord } from "../model/types.js";
import {
  beganAt,
  coveredMs,
  isOpenCall,
  isRefusedCall,
  type Interval,
} from "./turn-times.js";

/** The turn a live runner is running, as the report needs it. */
export interface RunningTurn {
  sessionKey: string;
  /** The id of the `turn.started` of this turn: the log's open turn must be that same event. */
  startedEvent: string;
  /** The tool calls the runner has recorded so far; empty when it has recorded none. */
  toolCalls: readonly ToolCallRecord[];
  /** The ids of the messages of people its agent has: from its prompt, or taken since. */
  messages?: readonly string[];
  /** The newest of what it thought. */
  thoughts?: readonly LiveThought[];
}

/** A record of a turn in flight, as the store keeps it (`LiveTurnRecord`). */
interface LiveTurn {
  sessionKey: string;
  startedEvent: string;
  runner: string;
  toolCalls: ToolCallRecord[];
  messages?: string[];
  thoughts?: LiveThought[];
}

/** The task's lease: who holds it and until when, in milliseconds (`Store.leaseOwner`). */
interface Lease {
  owner: string;
  expiresAt: number;
}

/**
 * The turn running now: the record of the runner that holds the task's lease, when that lease
 * has not expired at `now`. A record of any other runner is one left behind by a runner that is
 * gone, and is not a running turn.
 */
export function runningTurnOf(
  lease: Lease | undefined,
  live: readonly LiveTurn[],
  now: number,
): RunningTurn | undefined {
  if (lease === undefined || lease.expiresAt <= now) return undefined;
  const record = live.findLast((turn) => turn.runner === lease.owner);
  if (record === undefined) return undefined;
  return {
    sessionKey: record.sessionKey,
    startedEvent: record.startedEvent,
    toolCalls: record.toolCalls,
    ...(record.messages !== undefined && { messages: record.messages }),
    ...(record.thoughts !== undefined && { thoughts: record.thoughts }),
  };
}

/** When things ended whose end the log does not say to the moment (docs/telemetry.md). */
export interface NotedTimes {
  /** By the id of its `check.ran`, which is written with what followed the check. */
  checkEnds?: ReadonlyMap<string, number>;
  /** The last sign of the runner that had the task, when it died and none came after it. */
  diedAt?: number;
}

/** The running turn as the report prints it: how long it has run, and its tool calls so far. */
export interface RunningTurnTimes {
  sessionKey: string;
  /** The time of the turn's `turn.started`. */
  startedAt: string;
  /** The clock the report was made with: the running turn's time is counted to here. */
  reportedAt: string;
  /** How long the turn has run, to `reportedAt`. */
  ms: number;
  /** Tool calls the runner has recorded so far, and how many of them have not ended. */
  toolCalls: number;
  openToolCalls: number;
  /**
   * Time covered by at least one of those calls, a call that has not ended counted to
   * `reportedAt`; absent when the turn has no recorded call that carries a start (a turn that has
   * run no tool yet, or a runner that records none): nothing is known, which is not zero.
   */
  toolMs?: number;
}

/**
 * The intervals of the calls, one that is still running counted to `now`. A call the policy
 * refused is in none, however the adapter left it (`isRefusedCall`), and neither is one the agent
 * reported and left waiting: it never ran. Undefined when no call carries a time.
 */
export function callIntervals(
  calls: readonly ToolCallRecord[],
  now?: number,
): Interval[] | undefined {
  if (calls.every((call) => call.startedAt === undefined)) return undefined;
  const out: Interval[] = [];
  for (const call of calls) {
    const began = beganAt(call);
    if (began === undefined || isRefusedCall(call)) continue;
    // A call that has not ended is counted only while it is running: one the agent left waiting
    // (`pending`) has begun nothing, and may yet be refused.
    if (call.endedAt === undefined && !isOpenCall(call)) continue;
    const start = Date.parse(began);
    const end = call.endedAt === undefined ? now : Date.parse(call.endedAt);
    if (end === undefined || !(end >= start)) continue;
    out.push({ start, end });
  }
  return out;
}

/**
 * The report of the running turn. Its time is from its `turn.started` to the clock the report
 * was made with, as a finished turn's is to the event that ended it. The tools' share counts a
 * call that has not ended to the same clock: the call is running, and its end is not invented
 * (decision 381), only the time it has run so far is given. It never exceeds the turn's own time.
 */
export function runningTurnTimes(
  running: RunningTurn,
  startedAt: number,
  now: number,
): RunningTurnTimes {
  const ms = Math.max(0, now - startedAt);
  const calls = running.toolCalls;
  const times: RunningTurnTimes = {
    sessionKey: running.sessionKey,
    startedAt: new Date(startedAt).toISOString(),
    reportedAt: new Date(now).toISOString(),
    ms,
    toolCalls: calls.length,
    openToolCalls: calls.filter(isOpenCall).length,
  };
  const spans = callIntervals(calls, now);
  if (spans !== undefined) times.toolMs = Math.min(ms, coveredMs(spans));
  return times;
}
