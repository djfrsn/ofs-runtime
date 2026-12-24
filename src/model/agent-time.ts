/**
 * How long agents worked: the sum over the turns that returned, as each `turn.completed` recorded
 * it (docs/events.md). One rule for the numbers of the control room and for `ofs show`.
 *
 * Missing is not zero, as with a cost: a turn with no recorded duration (one from an old log, or
 * a scorer's judge turn) is counted in `notRecorded` and adds no time. It is the agents' time; nothing here says, or
 * estimates, how long a person would have taken.
 */

/** How long one turn took, and how much of that at least one of its tool calls ran. */
export interface TurnTime {
  durationMs?: number;
  toolMs?: number;
}

export interface AgentTime {
  /** Sum of `durationMs` over the turns that recorded one; null when none did. */
  ms: number | null;
  /**
   * How much of `ms` was inside tool calls: the sum of `toolMs` over the same turns, never more
   * than a turn took; null when none of them says.
   */
  toolMs: number | null;
  /** The turns that returned, those of `notRecorded` included. */
  turns: number;
  /** Turns with no recorded duration: in no sum here. */
  notRecorded: number;
}

export const emptyAgentTime = (): AgentTime => ({
  ms: null,
  toolMs: null,
  turns: 0,
  notRecorded: 0,
});

/** Adds one turn. Mutates `sum` and returns it. */
export function addTurnTime(
  sum: AgentTime,
  { durationMs, toolMs }: TurnTime,
): AgentTime {
  sum.turns += 1;
  if (durationMs === undefined) {
    sum.notRecorded += 1;
    return sum;
  }
  sum.ms = (sum.ms ?? 0) + durationMs;
  if (toolMs !== undefined)
    sum.toolMs = (sum.toolMs ?? 0) + Math.min(toolMs, durationMs);
  return sum;
}

/** The time of some turns together. */
export function agentTimeOf(turns: readonly TurnTime[]): AgentTime {
  const sum = emptyAgentTime();
  for (const turn of turns) addTurnTime(sum, turn);
  return sum;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** `38m`, and from an hour on `1.4h`: as the control room writes the time of agents. */
const hoursText = (ms: number): string =>
  ms < HOUR
    ? `${Math.max(1, Math.round(ms / MINUTE))}m`
    : `${(Math.round((ms / HOUR) * 10) / 10).toFixed(1)}h`;

const turnsText = (count: number) => `${count} turn${count === 1 ? "" : "s"}`;

/**
 * A task's agent time in one line, with the time from its start to its end (or to now) beside it:
 * `1.4h over 5 turns, 38m of it in tool calls; 1 turn recorded no time; 3.2h from start to end`.
 */
export function agentTimeText(
  time: AgentTime,
  elapsed: { ms: number; ended: boolean },
): string {
  const parts: string[] = [];
  if (time.ms === null) parts.push(`not recorded (${turnsText(time.turns)})`);
  else {
    const tools =
      time.toolMs === null
        ? ""
        : `, ${time.toolMs === 0 ? "none" : hoursText(time.toolMs)} of it in tool calls`;
    parts.push(
      `${hoursText(time.ms)} over ${turnsText(time.turns - time.notRecorded)}${tools}`,
    );
    if (time.notRecorded > 0)
      parts.push(`${turnsText(time.notRecorded)} recorded no time`);
  }
  parts.push(
    `${hoursText(elapsed.ms)} from start to ${elapsed.ended ? "end" : "now"}`,
  );
  return parts.join("; ");
}
