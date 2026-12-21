/**
 * The time a turn's tool calls took, from the times the driver's collector recorded on each call
 * (`ToolCallRecord.startedAt` and `endedAt`, docs/harness.md). `turn.completed` carries the
 * result, so a reader of the log can split a turn into the model's share and the tools' share
 * without reading every call (docs/events.md).
 *
 * Tool calls can overlap (an agent may run two at once), so the time is the wall time covered by
 * at least one call, never the sum of the calls.
 */
import type { ToolCallRecord } from "../model/types.js";

/** A stretch of time, in milliseconds since the epoch; `end` is never before `start`. */
export interface Interval {
  start: number;
  end: number;
}

/** The interval between two ISO times; undefined when either is missing, unreadable or reversed. */
export function intervalOf(
  startedAt: string | undefined,
  endedAt: string | undefined,
): Interval | undefined {
  if (startedAt === undefined || endedAt === undefined) return undefined;
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
    return undefined;
  return { start, end };
}

/**
 * A call the permission policy refused. The runtime stopped it itself, so it ran for no time at
 * all: the report of a task's time counts no second of it, whether the agent's adapter left it
 * open or followed the refusal with a failed status of its own (D-live-turn-1).
 */
export function isRefusedCall(call: ToolCallRecord): boolean {
  return call.permission === "denied";
}

/** The status of a call the agent has reported but not begun: it waits, often for permission. */
const NOT_STARTED = "pending";

/**
 * A call that is **running** at the moment a report is made: it has a start, has not reached a
 * final status, was not refused, and the agent has not left it waiting (`pending`). A report of a
 * turn in flight counts such a call among the ones that have not ended and counts its seconds so
 * far; a refused call and one that is still waiting are in neither.
 */
export function isOpenCall(call: ToolCallRecord): boolean {
  return (
    call.startedAt !== undefined &&
    call.endedAt === undefined &&
    call.status !== NOT_STARTED &&
    !isRefusedCall(call)
  );
}

/** The intervals merged where they touch or overlap, in order of their start. */
export function mergeIntervals(intervals: readonly Interval[]): Interval[] {
  const merged: Interval[] = [];
  for (const next of intervals.toSorted((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last !== undefined && next.start <= last.end)
      last.end = Math.max(last.end, next.end);
    else merged.push({ ...next });
  }
  return merged;
}

/** The time covered by at least one of the intervals, in milliseconds. */
export function coveredMs(intervals: readonly Interval[]): number {
  return mergeIntervals(intervals).reduce((ms, i) => ms + i.end - i.start, 0);
}

/** What `turn.completed` says about the time of the turn's tool calls. */
export interface ToolTime {
  /** Wall time covered by at least one tool call that has a start and an end. */
  toolMs: number;
  /** The tool calls that have both; the others (never finished) are in no time. */
  toolCallsTimed: number;
}

/**
 * The tool time of a turn. A turn without tool calls spent none. A turn whose calls carry no
 * start at all came from a driver that records no times (the scripted agent, unless its script
 * gives them): nothing is known, which is not zero, so the result is undefined.
 *
 * A call the policy **refused** is in no time, even when the agent's adapter closed it as failed
 * of its own accord: nothing of it ran, and the log must not say the tools took time the report
 * of the same task gives to nobody (`isRefusedCall`, D-live-turn-1).
 */
export function toolTime(
  calls: readonly ToolCallRecord[],
): ToolTime | undefined {
  if (calls.length === 0) return { toolMs: 0, toolCallsTimed: 0 };
  if (calls.every((call) => call.startedAt === undefined)) return undefined;
  const timed = calls.flatMap((call) => {
    if (isRefusedCall(call)) return [];
    const interval = intervalOf(call.startedAt, call.endedAt);
    return interval === undefined ? [] : [interval];
  });
  return { toolMs: coveredMs(timed), toolCallsTimed: timed.length };
}
