/**
 * Where the time of a task went, from its event log and its stored turns: for the task, for each
 * stage visit and each attempt of it, stretch by stretch. `ofs show <task> --times` prints the sums
 * (docs/cli.md) and the control room's server gives the stretches (`GET /api/task/<id>/elapsed`,
 * docs/ui.md): both are of the one answer made here, so they cannot disagree. Nothing here reads a
 * clock of its own: the answer for a task that has ended is always the same, and one that goes on
 * is counted to the clock the caller gives.
 *
 * `times-fold.ts` reads the events and `stretches.ts` has the kinds of time. Every millisecond from
 * the task's first event on is in one stretch, so the stretches of an attempt add up to it, the
 * attempts to the visit, and the visits with the time before the first stage to the task.
 *
 * A time belongs to the visit of the latest `stage.started` or `stage.ended` before it, so a visit
 * holds the gates that opened after the stage ended and the choice of the next edge; and to the
 * attempt whose turn began last. Scores and their judge turns are written after a task's run and
 * are left out; the judge turns of a gate's policy (docs/autonomy.md) are asked while it runs, name
 * the visit, and count.
 */
import { isCheckRun } from "./check-runs.js";
import type { OfsEvent } from "./events.js";
import { taskSyncTimes } from "../deliver/state.js";
import type { SyncTime } from "../deliver/sync-types.js";
import type {
  NotedTimes,
  RunningTurn,
  RunningTurnTimes,
} from "./times-running.js";
import {
  commandTimes,
  type CommandTime,
  type TimedTurn,
} from "./command-times.js";
import { isTaskWork } from "./times-events.js";
import {
  timesOf,
  TimesFold,
  type LiveWork,
  type OpenAttempt,
  type OpenVisit,
} from "./times-fold.js";
import {
  noTimes,
  STRETCH_KINDS,
  type KindTimes,
  type StretchKind,
} from "./stretches.js";

/** The times of the task, of one stage visit, or of the task before its first stage. */
export interface TimesRow {
  /** The stage and visit of a visit's row; absent on the task's row and the row before the first stage. */
  stage?: string;
  visit?: number;
  /** The sum of `kinds`. */
  wallMs: number;
  /** The time of each kind: the sum of the row's stretches of it. */
  kinds: KindTimes;
  /** Agent turns that returned in the row. */
  turns: number;
  /**
   * Turns that were started and never returned: cut by a limit, failed, stopped by a cancel, or
   * dead with their runner. Their time is agent time and is not split.
   */
  turnsUnfinished: number;
  /**
   * Turns that were started and are running at the moment the report was made: at most one, and
   * only when the report was given the record of a live runner (`TaskTimes.running`).
   */
  turnsRunning: number;
  /** The runtime's checks: how many ran. */
  checks: number;
}

/** A time that is of one kind, and that no other stretch has. */
interface Stretch {
  kind: StretchKind;
  /** ISO 8601. */
  start: string;
  /** How long it was. Absent on the last stretch of a task that goes on: it has no end. */
  ms?: number;
}

/** One attempt of a visit: the time from its turn's start to the next one's. */
export interface AttemptTimes {
  /** 1 for a stage that asks no agent. `ofs retry` counts from 1 again, in the same visit. */
  attempt: number;
  /** The sum of its stretches; one without an end is counted to `reportedAt`. */
  ms: number;
  stretches: Stretch[];
}

/** The row of a visit, or of the time before the first stage, with its attempts in order. */
export interface VisitTimes extends TimesRow {
  attempts: AttemptTimes[];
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
  /**
   * The times of the task's first event and of its last one: for a task that has ended, the last
   * of the run that ended it. Absent for a task with no event.
   */
  startedAt?: string;
  endedAt?: string;
  /** The clock the report was made with, for a task whose time goes on: it is counted to here. */
  reportedAt?: string;
  /** The turn running at the moment the report was made, when one was (394). */
  running?: RunningTurnTimes;
  /** Turns whose `turn.completed` carries no duration: a log from before the runtime recorded one. */
  turnsWithoutTimes: number;
  task: TimesRow;
  /** The task before its first stage started (the wait for a runner, the first edge). */
  beforeFirstStage: VisitTimes;
  /** One row per stage visit, in the order the task made them. */
  visits: VisitTimes[];
  /** Commands of the agents' tool calls, the one that took the most time first. */
  commands: CommandTime[];
}

const totalOf = (kinds: KindTimes): number =>
  STRETCH_KINDS.reduce((ms, kind) => ms + kinds[kind], 0);

const iso = (ms: number): string => new Date(ms).toISOString();

function attemptTimes({ attempt, spans }: OpenAttempt): AttemptTimes {
  return {
    attempt,
    ms: totalOf(timesOf(spans)),
    stretches: spans.map(({ kind, start, end }) => ({
      kind,
      start: iso(start),
      ms: end - start,
    })),
  };
}

function visitTimes({ attempts, ...visit }: OpenVisit): VisitTimes {
  const kinds = timesOf(attempts.flatMap(({ spans }) => spans));
  return {
    ...visit,
    wallMs: totalOf(kinds),
    kinds,
    attempts: attempts.map(attemptTimes),
  };
}

/** The task's row: the sum of every other row. */
function sumRows(rows: readonly TimesRow[]): TimesRow {
  const total: TimesRow = {
    wallMs: 0,
    kinds: noTimes(),
    turns: 0,
    turnsUnfinished: 0,
    turnsRunning: 0,
    checks: 0,
  };
  for (const row of rows) {
    for (const key of [
      "wallMs",
      "turns",
      "turnsUnfinished",
      "turnsRunning",
      "checks",
    ] as const)
      total[key] += row[key];
    for (const kind of STRETCH_KINDS) total.kinds[kind] += row.kinds[kind];
  }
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

/** What the report is given beyond the log: the clock it is made with and what goes on now. */
export interface TimesOptions {
  /**
   * The clock the report is made with, in milliseconds: a task that has not ended is counted to
   * it. Without one every task is counted to its last event.
   */
  now?: number;
  /** What the machine says of the task while a runner has it; absent when none has. */
  live?: LiveWork;
  /** The turn a live runner is running now, from the store (`runningTurnOf`, 394). */
  running?: RunningTurn;
  /** What the runtime noted beside the log of when things ended (docs/telemetry.md). */
  noted?: NotedTimes;
}

/** The last stretch of the attempt the task is at has no end. */
function openLast(visits: readonly VisitTimes[]): void {
  let last: Stretch | undefined;
  for (const { attempts } of visits)
    for (const { stretches } of attempts)
      for (const one of stretches)
        if (last === undefined || one.start >= last.start) last = one;
  delete last?.ms;
}

/** The times of one task from its events, in log order, and its stored turns. */
export function taskTimes(
  events: readonly OfsEvent[],
  turns: readonly TimedTurn[],
  options: TimesOptions = {},
): TaskTimes {
  const { now, live } = options;
  const fold = new TimesFold(events, turns, options.noted);
  const running =
    now !== undefined && fold.goesOn(live !== undefined)
      ? fold.upTo(now, live, options.running)
      : undefined;
  fold.settle();
  const [beforeFirstStage, ...visits] = fold.visits.map(visitTimes);
  if (beforeFirstStage === undefined) throw new Error("a task has a beginning");
  const all = [beforeFirstStage, ...visits];
  if (fold.open) openLast(all);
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
  const work = events.filter(isTaskWork);
  const times: TaskTimes = {
    turnsWithoutTimes: fold.turnsWithoutTimes,
    task: sumRows(all),
    beforeFirstStage,
    visits,
    checks: checkTimes(work),
    syncs: taskSyncTimes(work),
    commands: commandTimes(counted, {
      ...(now !== undefined && { now }),
      waits: fold.poolWaits,
    }),
  };
  if (fold.first !== undefined) {
    times.startedAt = iso(fold.first);
    times.endedAt = iso(fold.lastEvent);
    if (fold.open) times.reportedAt = iso(fold.last);
  }
  if (running !== undefined) times.running = running;
  return times;
}
