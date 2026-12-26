/**
 * Where the time of a task went, folded from its event log and its stored turns: for the task and
 * for each stage visit, the wall time and what it was spent on. `ofs show <task> --times` prints
 * it (docs/cli.md). Nothing here reads a clock of its own: the answer for a log is always the
 * same, except for a turn that is running at the moment the report is made, which is counted to
 * the clock the caller gives (`TimesOptions` and `times-running.ts`, 394).
 *
 * The time between two events of the task is one of three things, decided by what the log said
 * before it: a **gate was open**; else **no runner** held the task (it waited for a slot, for the
 * next run of a command stage, or for a person); else a runner was **running** it. Running time
 * is then split by the durations the events carry: the **agent**'s turns (`turn.completed`, and
 * the time of a turn that never returned), split into the model's share and the tools' share
 * where the turn says so; the runtime's
 * **checks** (`check.ran`); its **commands** (`command.ended`, `finally.ended`, `setup.ran`); and the rest,
 * which is the **runtime**'s own.
 *
 * Each stretch of time belongs to one row: the visit of the latest `stage.started` or
 * `stage.ended` before it, so a visit's row holds the gates that opened after the stage ended
 * and the choice of the next edge. The rows and the time before the first stage add up to the
 * task. Scores and their judge turns are written after a task's run and are left out; the judge
 * turns of a gate's policy (docs/autonomy.md) are asked while it runs, name the visit, and count.
 */
import { isCheckRun } from "./check-runs.js";
import type { EventOf, OfsEvent } from "./events.js";
import { taskSyncTimes } from "../deliver/state.js";
import type { SyncTime } from "../deliver/sync-types.js";
import { isTitleEvent } from "./title-log.js";
import {
  type RunningTurn,
  type RunningTurnTimes,
  runningTurnTimes,
} from "./times-running.js";
import {
  commandTimes,
  type CommandTime,
  type TimedTurn,
} from "./command-times.js";

/** The times of the task, of one stage visit, or of the task before its first stage. */
export interface TimesRow {
  /** The stage and visit of a visit's row; absent on the task's row and the row before the first stage. */
  stage?: string;
  visit?: number;
  /** Time between the events of the row: the sum of the five parts below `wallMs`'s split. */
  wallMs: number;
  /** Agent turns that returned in the row, and how long they and the unfinished ones took. */
  turns: number;
  /**
   * Turns that were started and never returned: cut by a limit, failed, stopped by a cancel, or
   * dead with their runner. Their time is agent time and is not split.
   */
  turnsUnfinished: number;
  /**
   * Turns that were started and are running at the moment the report was made: at most one, and
   * only when the report was given the record of a live runner (`TaskTimes.running`). Its time is
   * agent time, counted to that moment.
   */
  turnsRunning: number;
  agentMs: number;
  /** The model's share and the tools' share of the turns that say how long their tool calls took. */
  modelMs: number;
  toolMs: number;
  /** Agent time of the turns that do not say, and of the unfinished ones: neither the model's nor the tools'. */
  unsplitMs: number;
  /** The runtime's checks: how many ran and how long they took. */
  checks: number;
  checksMs: number;
  /** Commands of command stages and of `x-ofs.finally` steps. */
  commandsMs: number;
  /** Time with a gate open. */
  gateMs: number;
  /** Time with no gate open and no runner. */
  noRunnerMs: number;
  /** Time a runner ran the task that is in no turn, check or command: the runtime's own. */
  runtimeMs: number;
}

/** Runtime checks are separate from worker tool calls, even for identical commands. */
interface CheckTime {
  stage: string;
  name: string;
  command: string;
  ms: number;
  runs: Array<{
    eventId: string;
    checkedCommit?: string | undefined;
    visit: number;
    attempt: number;
    durationMs: number;
    passed: boolean;
    timedOut: boolean;
    exitCode: number | null;
  }>;
}

export interface TaskTimes {
  checks: CheckTime[];
  /** The target syncs of delivering stages: runtime time, with the fetch's share (docs/delivery.md). */
  syncs: SyncTime[];
  /** The times of the task's first and last event; absent for a task with no event. */
  startedAt?: string;
  endedAt?: string;
  /**
   * The turn running at the moment the report was made, when one was (394). Everything
   * that has ended is still counted to the event that ended it (decision 384); this turn alone is
   * counted to `running.reportedAt`, and so is the task's `wallMs`.
   */
  running?: RunningTurnTimes;
  /** Turns whose `turn.completed` carries no duration: a log from before the runtime recorded one. */
  turnsWithoutTimes: number;
  task: TimesRow;
  /** The task before its first stage started (the wait for a runner, the first edge). */
  beforeFirstStage: TimesRow;
  /** One row per stage visit, in the order the task made them. */
  visits: TimesRow[];
  /** Commands of the agents' tool calls, the one that took the most time first. */
  commands: CommandTime[];
}

/** A row and the running time it has not yet split. */
interface OpenRow extends TimesRow {
  runningMs: number;
}

function emptyRow(stage?: string, visit?: number): OpenRow {
  const row: OpenRow = {
    wallMs: 0,
    turns: 0,
    turnsUnfinished: 0,
    turnsRunning: 0,
    agentMs: 0,
    modelMs: 0,
    toolMs: 0,
    unsplitMs: 0,
    checks: 0,
    checksMs: 0,
    commandsMs: 0,
    gateMs: 0,
    noRunnerMs: 0,
    runtimeMs: 0,
    runningMs: 0,
  };
  if (stage !== undefined) row.stage = stage;
  if (visit !== undefined) row.visit = visit;
  return row;
}

/** What the fold knows after each event. */
interface Fold {
  before: OpenRow;
  visits: OpenRow[];
  current: OpenRow;
  /** Ids of the gates that are open. */
  gates: Set<string>;
  /** The task is at an end: a gate it left open waits for no answer, until a retry. */
  ended: boolean;
  running: boolean;
  /** Time of the event before, in milliseconds. */
  last: number | undefined;
  /** The turn in flight: the latest `turn.started` that nothing has ended yet (decision 143). */
  openTurn: { sessionKey: string; eventId: string; at: number } | undefined;
  turnsWithoutTimes: number;
}

/**
 * Events that are not the task's work. Written after its run: scores, judge turns and their
 * sessions, corrections of what a turn's event says, and what is said of the commit it landed
 * (`ofs mark`), maybe days later. Written beside it: the title a model gives the task, and the
 * sorting of the factory's complaints.
 * A judge turn that names a visit was asked while the task ran, by the policy of a gate.
 */
function isTaskWork(event: OfsEvent): boolean {
  if (/^(?:score\.|bench\.|complaint\.sort|mark\.given$)/.test(event.type))
    return false;
  if (event.type === "turn.corrected" || isTitleEvent(event)) return false;
  if (event.type === "turn.started" || event.type === "turn.completed")
    return event.payload.kind !== "judge" || event.payload.visit !== undefined;
  if (event.type === "session.configured")
    return event.payload.kind !== "judge";
  return true;
}

/** The time since the event before goes to the current row, as what the log said it was. */
function addElapsed(fold: Fold, at: number): void {
  const ms = fold.last === undefined ? 0 : Math.max(0, at - fold.last);
  fold.last = at;
  const row = fold.current;
  row.wallMs += ms;
  if (fold.gates.size > 0 && !fold.ended) row.gateMs += ms;
  else if (fold.running) row.runningMs += ms;
  else row.noRunnerMs += ms;
}

/**
 * One agent turn. Its duration is the one it carries; a log from before that takes the time
 * between the turn's two events, which is close (the step of a turn holds little else).
 */
function addTurn(fold: Fold, event: EventOf<"turn.completed">, at: number) {
  const { durationMs, toolMs, sessionKey } = event.payload;
  const started =
    fold.openTurn?.sessionKey === sessionKey ? fold.openTurn.at : undefined;
  // A gate's judge turns return while the turn that decided the gate waits for its step to end.
  if (event.payload.kind !== "judge") fold.openTurn = undefined;
  if (durationMs === undefined) fold.turnsWithoutTimes += 1;
  const duration =
    durationMs ?? (started === undefined ? 0 : Math.max(0, at - started));
  const row = fold.current;
  row.turns += 1;
  row.agentMs += duration;
  if (toolMs === undefined) {
    row.unsplitMs += duration;
    return;
  }
  // A script may give calls longer than the turn took: the tools never get more than the turn.
  const tools = Math.min(toolMs, duration);
  row.toolMs += tools;
  row.modelMs += duration - tools;
}

/**
 * A turn that was started and did not return is over at the first event that says so: the error
 * or the stop that ended it, the end of its runner, or, for a turn that died with its process,
 * the next turn's start (which then includes the time until the task was run again: the log
 * does not say when a process died). Its time is the agent's, and nothing splits it.
 */
function closeOpenTurn(fold: Fold, at: number): void {
  if (fold.openTurn === undefined) return;
  const ms = Math.max(0, at - fold.openTurn.at);
  fold.openTurn = undefined;
  fold.current.turnsUnfinished += 1;
  fold.current.agentMs += ms;
  fold.current.unsplitMs += ms;
}

/** The visit a `stage.ended` closes becomes the current row again (a scope stage after its child). */
function visitOf(fold: Fold, event: EventOf<"stage.ended">): OpenRow {
  return (
    fold.visits.findLast(
      (row) => row.stage === event.stage && row.visit === event.payload.visit,
    ) ?? fold.current
  );
}

/**
 * Whether the task waits for an answer after the event. One that ended at an open gate (cancelled
 * there) waits for none, until a retry makes it wait again.
 */
function applyWaiting(fold: Fold, event: OfsEvent): void {
  const { type, payload } = event;
  if (type === "gate.opened" || type === "gate.reopened")
    fold.gates.add(payload.gateId);
  else if (type === "gate.answered") fold.gates.delete(payload.gateId);
  else if (type === "task.retried") fold.ended = false;
  else if (/^task\.(completed|failed|cancelled)$/.test(type)) fold.ended = true;
}

/** What the event changes for the time after it: the current row, the gates, the runner. */
function applyState(fold: Fold, event: OfsEvent): void {
  switch (event.type) {
    case "stage.started": {
      const row = emptyRow(event.stage ?? "?", event.payload.visit);
      fold.visits.push(row);
      fold.current = row;
      break;
    }
    case "stage.ended":
      fold.current = visitOf(fold, event);
      break;
    // A runner's `runner.started` is appended with its first step, which can be after the
    // `turn.started` or `command.started` of that step: each of them says a runner is at work.
    case "runner.started":
    case "turn.started":
    case "command.started":
    case "finally.started":
      fold.running = true;
      break;
    case "runner.stopped":
      fold.running = false;
      break;
    default:
      applyWaiting(fold, event);
      break;
  }
}

/** The durations the event carries, added to the current row. */
function applyDurations(fold: Fold, event: OfsEvent, at: number): void {
  const row = fold.current;
  switch (event.type) {
    case "turn.started":
      // A judge turn always carries its duration; one that never returned is the runtime's time.
      if (event.payload.kind === "judge") break;
      closeOpenTurn(fold, at);
      fold.openTurn = {
        sessionKey: event.payload.sessionKey,
        eventId: event.id,
        at,
      };
      break;
    case "error":
    case "turn.limited":
    case "work.stopped":
    case "runner.stopped":
      closeOpenTurn(fold, at);
      break;
    case "turn.completed":
      addTurn(fold, event, at);
      break;
    case "check.ran":
      row.checks += isCheckRun(event) ? 1 : 0;
      row.checksMs += event.payload.durationMs;
      break;
    case "command.ended":
    case "finally.ended":
    case "setup.ran":
      row.commandsMs += event.payload.durationMs;
      break;
    default:
      break;
  }
}

/** The row as it is reported: the running time that no turn, check or command took is the runtime's. */
function closeRow(row: OpenRow): TimesRow {
  const { runningMs, ...out } = row;
  out.runtimeMs = Math.max(
    0,
    runningMs - row.agentMs - row.checksMs - row.commandsMs,
  );
  return out;
}

/** The fields of a row that are counts and times, which the task's row sums. */
const SUMMED: readonly Exclude<keyof TimesRow, "stage" | "visit">[] = [
  "wallMs",
  "turns",
  "turnsUnfinished",
  "turnsRunning",
  "agentMs",
  "modelMs",
  "toolMs",
  "unsplitMs",
  "checks",
  "checksMs",
  "commandsMs",
  "gateMs",
  "noRunnerMs",
  "runtimeMs",
];

/** The task's row: the sum of every other row. */
function sumRows(rows: readonly TimesRow[]): TimesRow {
  const total: TimesRow = closeRow(emptyRow());
  for (const row of rows) for (const key of SUMMED) total[key] += row[key];
  return total;
}

/** Preserve exact arguments and the original events. A later run never replaces a failure. */
function checkTimes(events: readonly OfsEvent[]): CheckTime[] {
  const groups = new Map<string, CheckTime>();
  for (const event of events) {
    if (!isCheckRun(event)) continue;
    const stage = event.stage ?? "?";
    const {
      name,
      command,
      visit,
      attempt,
      durationMs,
      passed,
      timedOut,
      exitCode,
    } = event.payload;
    const key = JSON.stringify([stage, name, command]);
    const group: CheckTime = groups.get(key) ?? {
      stage,
      name,
      command,
      ms: 0,
      runs: [],
    };
    group.ms += durationMs;
    group.runs.push({
      eventId: event.id,
      checkedCommit: event.payload.checkedCommit,
      visit,
      attempt,
      durationMs,
      passed,
      timedOut,
      exitCode,
    });
    groups.set(key, group);
  }
  return [...groups.values()].toSorted((a, b) => b.ms - a.ms);
}

/** What the report is given beyond the log: the clock it is made with and the turn running now. */
export interface TimesOptions {
  /**
   * The clock the report is made with, in milliseconds. Only a running turn is counted to it;
   * without one the report of a log is the same whenever it is made (decision 384).
   */
  now?: number;
  /** The turn a live runner is running now, from the store (`runningTurnOf`, 394). */
  running?: RunningTurn;
}

/**
 * The turn that is running at `now`, when the log's open turn is the one the live runner
 * reported: the time since the last event goes to the current row, and the turn's own time is
 * that row's agent time, split by the tool calls the runner has recorded so far.
 */
function addRunningTurn(
  fold: Fold,
  running: RunningTurn,
  now: number,
): RunningTurnTimes | undefined {
  const open = fold.openTurn;
  // The record names the `turn.started` it belongs to: a record of an earlier turn of the same
  // conversation, left behind by a delete that failed, is not this turn.
  if (open === undefined || open.eventId !== running.startedEvent)
    return undefined;
  addElapsed(fold, now);
  const times = runningTurnTimes(running, open.at, now);
  fold.openTurn = undefined;
  const row = fold.current;
  row.turnsRunning += 1;
  row.agentMs += times.ms;
  if (times.toolMs === undefined) row.unsplitMs += times.ms;
  else {
    row.toolMs += times.toolMs;
    row.modelMs += times.ms - times.toolMs;
  }
  return times;
}

/** The times of one task from its events, in log order, and its stored turns. */
export function taskTimes(
  events: readonly OfsEvent[],
  turns: readonly TimedTurn[],
  options: TimesOptions = {},
): TaskTimes {
  const before = emptyRow();
  const fold: Fold = {
    before,
    visits: [],
    current: before,
    gates: new Set(),
    ended: false,
    running: false,
    last: undefined,
    openTurn: undefined,
    turnsWithoutTimes: 0,
  };
  const work = events.filter(isTaskWork);
  for (const event of work) {
    const at = Date.parse(event.time);
    addElapsed(fold, at);
    applyDurations(fold, event, at);
    applyState(fold, event);
  }
  const running =
    options.running === undefined || options.now === undefined
      ? undefined
      : addRunningTurn(fold, options.running, options.now);
  const beforeFirstStage = closeRow(fold.before);
  const visits = fold.visits.map(closeRow);
  // The commands of the turn running now are in the table beside the stored ones: a turn that has
  // not ended has no stored transcript, and its command is the one the question is about.
  const counted: TimedTurn[] =
    running === undefined || options.running === undefined
      ? [...turns]
      : [
          ...turns,
          {
            kind: "stage",
            toolCalls: options.running.toolCalls,
            running: true,
          },
        ];
  const times: TaskTimes = {
    turnsWithoutTimes: fold.turnsWithoutTimes,
    task: sumRows([beforeFirstStage, ...visits]),
    beforeFirstStage,
    visits,
    checks: checkTimes(work),
    syncs: taskSyncTimes(work),
    commands: commandTimes(
      counted,
      options.now === undefined ? {} : { now: options.now },
    ),
  };
  const first = work[0];
  const last = work.at(-1);
  if (first !== undefined) times.startedAt = first.time;
  if (last !== undefined) times.endedAt = last.time;
  if (running !== undefined) times.running = running;
  return times;
}
