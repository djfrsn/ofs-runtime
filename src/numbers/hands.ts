/**
 * How often the factory needed a hand (docs/ui.md, "Numbers"): acts that only exist when something
 * went wrong, the changes of mind counted apart from them, the notes, and the mean work between
 * interrupts, over a range and by day. Folded per task in `task-numbers.ts`; summed here.
 */
import { byName, type NamedMeasure } from "./by-name.js";
import { dayName, dayOf, daySpan, type TimeRange } from "./range.js";
import type { Intervention } from "./report.js";
import { terminalAt } from "./facts.js";
import type { TaskNumbers } from "./task-numbers.js";

/** How many days the share of a day looks back over, that day included. */
export const WEEK_DAYS = 7;

/**
 * The tasks the share done autonomously is of: a task that checks the merged change of another one
 * makes no change itself, so checks neither raise nor lower it.
 */
export const makingChanges = (tasks: readonly TaskNumbers[]): TaskNumbers[] =>
  tasks.filter((t) => t.check !== true);

/** Done autonomously: the task completed and nobody gave it a hand. */
export const isClean = (t: TaskNumbers): boolean =>
  t.status === "completed" && t.hands === 0;

/** The interrupts of a set of tasks, by kind: those that failed, and those completed with a hand. */
function interruptsOf(tasks: readonly TaskNumbers[]) {
  return {
    failed: tasks.filter((t) => t.status === "failed"),
    assisted: tasks.filter((t) => t.status === "completed" && t.hands > 0),
  };
}

/** Tasks that ended for each interrupt; null when there was none. */
const workBetween = (ended: number, interrupts: number): number | null =>
  interrupts === 0 ? null : ended / interrupts;

/** The numbers of one set of tasks that ended. */
export interface HandNumbers {
  /** Acts that only exist when something went wrong. */
  hands: Intervention;
  /** `hands` by what each was (`HandKind`), most first; a kind there was none of is absent. */
  handKinds: NamedMeasure[];
  /** Acts that may be a correction or a change of mind: never part of `hands`. */
  changesOfMind: Intervention;
  /** `changesOfMind` by what each was (`MindKind`), most first. */
  mindKinds: NamedMeasure[];
  /** `task.intervened` of kind `note`: never part of `hands`. */
  notes: Intervention;
  /** Tasks that ended for each interrupt, and the two kinds of interrupt it divides by. */
  workBetweenInterrupts: {
    mean: Intervention["count"];
    failed: Intervention["count"];
    assisted: Intervention["count"];
  };
}

/** A value and the tasks behind it. */
const measure = (value: number | null, of: readonly TaskNumbers[]) => ({
  value,
  tasks: of.map((t) => t.taskId).toSorted(),
});

export function handNumbers(tasks: readonly TaskNumbers[]): HandNumbers {
  const acts = (key: "hands" | "changesOfMind" | "notes"): Intervention => {
    const behind = tasks.filter((t) => t[key] > 0);
    const count = behind.reduce((sum, t) => sum + t[key], 0);
    return {
      count: measure(count, behind),
      mean: tasks.length === 0 ? null : count / tasks.length,
    };
  };
  const { failed, assisted } = interruptsOf(tasks);
  const interrupts = [...failed, ...assisted];
  return {
    hands: acts("hands"),
    handKinds: byName(tasks, (t) => t.handKinds),
    changesOfMind: acts("changesOfMind"),
    mindKinds: byName(tasks, (t) => t.mindKinds),
    notes: acts("notes"),
    workBetweenInterrupts: {
      mean: measure(workBetween(tasks.length, interrupts.length), interrupts),
      failed: measure(failed.length, failed),
      assisted: measure(assisted.length, assisted),
    },
  };
}

/** The numbers of the tasks that ended on one UTC day. */
export interface DayNumbers {
  /** The day, `2026-03-01`. */
  day: string;
  /** Tasks that ended on it. */
  tasks: number;
  completed: number;
  failed: number;
  cancelled: number;
  /** How many of them had a hand, however they ended. */
  withHand: number;
  /** Hands on them, on whatever day each was given. */
  hands: number;
  /** Changes of mind on them, on whatever day each was made. */
  changesOfMind: number;
  /** The share (0 to 1) done autonomously; null when no task it is of ended. */
  clean: number | null;
  /**
   * The same share over the tasks that ended on this day and the six before it, those before the
   * range included; null when none did.
   */
  cleanWeek: number | null;
  /** Tasks that ended for each interrupt; null when there was no interrupt. */
  workBetweenInterrupts: number | null;
}

function cleanShare(ended: readonly TaskNumbers[]): number | null {
  const tasks = makingChanges(ended);
  return tasks.length === 0
    ? null
    : tasks.filter(isClean).length / tasks.length;
}

function dayNumbers(
  day: number,
  tasks: readonly TaskNumbers[],
  week: readonly TaskNumbers[],
): DayNumbers {
  const count = (is: (t: TaskNumbers) => boolean) => tasks.filter(is).length;
  const { failed, assisted } = interruptsOf(tasks);
  return {
    day: dayName(day),
    tasks: tasks.length,
    completed: count((t) => t.status === "completed"),
    failed: failed.length,
    cancelled: count((t) => t.status === "cancelled"),
    withHand: count((t) => t.hands > 0),
    hands: tasks.reduce((sum, t) => sum + t.hands, 0),
    changesOfMind: tasks.reduce((sum, t) => sum + t.changesOfMind, 0),
    clean: cleanShare(tasks),
    cleanWeek: cleanShare(week),
    workBetweenInterrupts: workBetween(
      tasks.length,
      failed.length + assisted.length,
    ),
  };
}

/** The tasks by the UTC day each ended on, as a count of days. */
function byEndDay(tasks: readonly TaskNumbers[]): Map<number, TaskNumbers[]> {
  const days = new Map<number, TaskNumbers[]>();
  for (const t of tasks) {
    const end = terminalAt(t);
    if (end === undefined) continue;
    const day = dayOf(end);
    const list = days.get(day);
    if (list === undefined) days.set(day, [t]);
    else list.push(t);
  }
  return days;
}

/**
 * One point for each UTC day the range touches, oldest first, over `tasks`, which ended in it. A
 * range without a start of its own (all time, from the epoch) starts on the day the first of them
 * ended, and has no point when none did. `before` are the tasks that ended before the range, which
 * only the share of seven days reads.
 */
export function numbersByDay(
  tasks: readonly TaskNumbers[],
  range: TimeRange | undefined,
  before: readonly TaskNumbers[] = [],
): DayNumbers[] {
  const days = byEndDay(tasks);
  const earlier = byEndDay(before);
  const span = daySpan(range, days.keys());
  if (span === undefined) return [];
  const points: DayNumbers[] = [];
  for (let day = span.first; day <= span.last; day++) {
    const week: TaskNumbers[] = [];
    for (let back = 0; back < WEEK_DAYS; back++)
      week.push(
        ...(days.get(day - back) ?? []),
        ...(earlier.get(day - back) ?? []),
      );
    points.push(dayNumbers(day, days.get(day) ?? [], week));
  }
  return points;
}

/** The definitions of these numbers, as docs/ui.md holds them. */
export const HAND_DEFINITIONS = {
  hands:
    "Acts that only exist when something went wrong, on the tasks in the range: an answer to a gate the runtime opened at a limit (gate.opened with mode limit, such as visit-limit), a task.retried, a task.reopened, a task.resolved by anyone but the runtime, and a task.intervened of the kinds take, push, merge, rerun, config and worktree. A push, a merge or an edit of the worktree that was told counts once with the push or merge the runtime noticed. The mean is that count divided by the tasks in the range.",
  handKinds:
    "The times it needed a person in the range by what each was, most first: limit (an answer at a limit), retried (task.retried), reopened (task.reopened), resolved (task.resolved), and the kinds of task.intervened (take, push, merge, rerun, config, worktree). They add up to that number. A kind there was none of is left out.",
  changesOfMind:
    "Acts a person can do at any time for any reason, which the record cannot tell from a correction, on the tasks in the range: a message to a worker (message.sent), an answer at a gate the blueprint declares that sent the work back (edge.chosen marked kickback after such a gate), and a task.cancelled by anyone but the runtime. They are never counted as times it needed a person and never lower the share done autonomously. The mean is that count divided by the tasks in the range.",
  mindKinds:
    "The times a person steered in the range by what each was, most first: rework (sent back at a gate), cancelled (task.cancelled) and message (message.sent). They add up to that number. A kind there was none of is left out.",
  notes:
    "task.intervened events of the kind note, on the tasks in the range: something written down about a task. A note is not a time it needed a person. The mean is that count divided by the tasks in the range.",
  workBetweenInterrupts:
    "Mean work between interrupts (after SEMI E10): the tasks that ended in the range, divided by the interrupts among them. An interrupt is a failed task or a completed task that needed a person at least once. There is no value when there was no interrupt.",
  interruptsFailed:
    "Interrupts that were failures: tasks whose last terminal event in the range set the status failed, whether or not a person had stepped in.",
  interruptsAssisted:
    "Interrupts that were assists: completed tasks in the range that needed a person, each counted once however often it did.",
  days: "One point for each UTC day the range touches, over the tasks in the range that ended on that day: how many ended, completed, failed and were cancelled, how many needed a person, how often they did, how often a person steered them, the share done autonomously and the mean work between interrupts, each as defined for the range, and the share done autonomously over the seven days that end with that day, which reads the days before the range as well. An act counts on the day its task ended, not the day it was made. The first and the last day hold only what is inside the range; all time starts on the day the first task ended. A day on which no task ended has no share and no mean.",
} as const satisfies Record<string, string>;
