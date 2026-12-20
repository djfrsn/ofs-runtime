/**
 * How the reasoning level of a turn reads where a turn is reported: `ofs log`, `ofs show` and
 * the MCP log. The level is on the envelope of `turn.completed` (`reasoning`), because it is
 * what the agent reported for the session the turn ran in, which is known only once the turn
 * returns. An event without one — an agent that offers no such option, or a log written before
 * the runtime recorded it — reads "not reported": nothing is guessed (docs/events.md).
 */
import type { TurnReasoning } from "../model/types.js";
import type { EventOf, OfsEvent } from "./events.js";

/** `medium (default)`, `high (selected)`, or `not reported`. */
function levelText(reasoning: TurnReasoning | undefined): string {
  return reasoning === undefined
    ? "not reported"
    : `${reasoning.level} (${reasoning.source})`;
}

/**
 * What a turn that returned ran on, for its line in the log: the adapter it ran through, the
 * model that answered and the effort it ran at — `(claude-code/opus, effort medium (default))`.
 * Empty when the envelope names no adapter, as the line of a turn that started is.
 */
export function turnRanOn(e: EventOf<"turn.completed">): string {
  if (!e.adapter) return "";
  return ` (${e.adapter}/${e.model ?? "?"}, effort ${levelText(e.reasoning)})`;
}

/** One reasoning level a task's turns ran at, and how many of them did. */
export interface EffortCount {
  /** `medium (default)`, `high (selected)` or `not reported`. */
  effort: string;
  turns: number;
}

/**
 * The reasoning levels of a task's completed turns, most turns first (ties by name); an empty
 * list when the task has no completed turn yet.
 */
export function turnEfforts(events: readonly OfsEvent[]): EffortCount[] {
  const counts = new Map<string, number>();
  for (const e of events) {
    if (e.type !== "turn.completed") continue;
    const effort = levelText(e.reasoning);
    counts.set(effort, (counts.get(effort) ?? 0) + 1);
  }
  return [...counts]
    .map(([effort, turns]) => ({ effort, turns }))
    .toSorted((a, b) => b.turns - a.turns || (a.effort < b.effort ? -1 : 1));
}
