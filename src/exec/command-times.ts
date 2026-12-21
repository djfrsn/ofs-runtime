/**
 * The commands of the agents' tool calls in one task, as the report of `ofs show <task> --times`
 * lists them (`times.ts`, docs/cli.md): one entry per command line with every run of it counted
 * and their times added.
 *
 * These are read from the turns stored with the task, not from the event log, which holds only
 * each turn's total (decision 384), and from the record of the turn a runner is running now,
 * whose calls that have not ended are counted to the moment of the report (D-live-turn-1).
 */
import type { ToolCallRecord, TurnKind } from "../model/types.js";
import { intervalOf, isOpenCall, isRefusedCall } from "./turn-times.js";

/** One command line agents ran in the task, with every run of it counted. */
export interface CommandTime {
  command: string;
  runs: number;
  /** The runs that have a start and an end; these and the running ones are in `ms`. */
  timedRuns: number;
  ms: number;
  /**
   * Runs of this command that the turn running now has started and not ended, when the report was
   * given that turn (D-live-turn-1). Their time so far, to the moment of the report, is in `ms`.
   * Absent when there is none.
   */
  runningRuns?: number;
}

/** A turn of the task as the store keeps it, as far as the commands are read from it. */
export interface TimedTurn {
  kind: TurnKind;
  toolCalls: readonly ToolCallRecord[];
  /**
   * The turn running at the moment of the report, whose calls that have not ended are counted to
   * that moment (`commandTimes`). Absent for every stored turn.
   */
  running?: boolean;
}

/** A command line with its runs of blanks made one, so the same command is one entry. */
function commandKey(command: string): string {
  return command.replace(/\s+/g, " ").trim();
}

/** One run of a command: the time it took, and whether it is still running at `now`. */
function runOf(
  call: ToolCallRecord,
  now: number | undefined,
): { ms: number; running: boolean } | undefined {
  // A command the permission policy refused is counted as a run and takes no time, however the
  // adapter left the call: nothing of it ran (`isRefusedCall`).
  if (isRefusedCall(call)) return undefined;
  const interval = intervalOf(call.startedAt, call.endedAt);
  if (interval !== undefined)
    return { ms: interval.end - interval.start, running: false };
  // A call of the turn running now that has not ended is counted to the moment of the report:
  // the command is still running, and that is the one the report exists to show. One the agent
  // reported and left waiting has begun nothing, so it is a run with no time (`isOpenCall`).
  if (now === undefined || call.startedAt === undefined || !isOpenCall(call))
    return undefined;
  const start = Date.parse(call.startedAt);
  if (!Number.isFinite(start)) return undefined;
  return { ms: Math.max(0, now - start), running: true };
}

/**
 * The commands of the agents' tool calls, identical command lines as one entry with its runs
 * counted, the one that took the most time first. A run without a start and an end is counted
 * and adds no time, unless it is a run of the turn running now, which is counted to `now`
 * (`options.now`, with the running turn among `turns`). Two runs of one command at the same time
 * add both their times.
 */
export function commandTimes(
  turns: readonly TimedTurn[],
  options: { now?: number } = {},
): CommandTime[] {
  const byCommand = new Map<string, CommandTime>();
  for (const turn of turns) {
    if (turn.kind === "judge") continue;
    for (const call of turn.toolCalls) {
      if (call.command === undefined) continue;
      const command = commandKey(call.command);
      const entry = byCommand.get(command) ?? {
        command,
        runs: 0,
        timedRuns: 0,
        ms: 0,
      };
      byCommand.set(command, entry);
      entry.runs += 1;
      const run = runOf(call, turn.running === true ? options.now : undefined);
      if (run === undefined) continue;
      entry.ms += run.ms;
      if (run.running) entry.runningRuns = (entry.runningRuns ?? 0) + 1;
      else entry.timedRuns += 1;
    }
  }
  return [...byCommand.values()].toSorted(
    (a, b) =>
      b.ms - a.ms || b.runs - a.runs || a.command.localeCompare(b.command),
  );
}
