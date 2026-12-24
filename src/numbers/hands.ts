/**
 * How often the factory needed you (docs/ui.md, "Numbers"): acts that only exist when something
 * went wrong, the changes of mind counted apart from them, the notes, and the mean work between
 * interrupts, over a range and by day. Folded per task in `task-numbers.ts`; summed here.
 */
import type { TimeRange } from "./range.js";
import type { Intervention } from "./report.js";
import { terminalAt, type TaskNumbers } from "./task-numbers.js";

const DAY = 86_400_000;

/** Done autonomously: the task completed and nobody stepped in. */
export const isClean = (t: TaskNumbers): boolean =>
  t.status === "completed" && t.hands === 0;

/** The interrupts of a set of tasks, by kind: those that failed, and those completed with help. */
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
  /** Acts that may be a correction or a change of mind: never part of `hands`. */
  changesOfMind: Intervention;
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
    changesOfMind: acts("changesOfMind"),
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
  /** How many of them needed you at least once, however they ended. */
  withHand: number;
  /** Changes of mind on them, on whatever day each was made. */
  changesOfMind: number;
  /** The share (0 to 1) done autonomously; null when no task ended. */
  clean: number | null;
  /** Tasks that ended for each interrupt; null when there was no interrupt. */
  workBetweenInterrupts: number | null;
}

function dayNumbers(day: number, tasks: readonly TaskNumbers[]): DayNumbers {
  const count = (is: (t: TaskNumbers) => boolean) => tasks.filter(is).length;
  const { failed, assisted } = interruptsOf(tasks);
  return {
    day: new Date(day * DAY).toISOString().slice(0, 10),
    tasks: tasks.length,
    completed: count((t) => t.status === "completed"),
    failed: failed.length,
    cancelled: count((t) => t.status === "cancelled"),
    withHand: count((t) => t.hands > 0),
    changesOfMind: tasks.reduce((sum, t) => sum + t.changesOfMind, 0),
    clean: tasks.length === 0 ? null : count(isClean) / tasks.length,
    workBetweenInterrupts: workBetween(
      tasks.length,
      failed.length + assisted.length,
    ),
  };
}

/**
 * One point for each UTC day the range touches, oldest first, over `tasks`, which ended in it. A
 * range without a start of its own (all time, from the epoch) starts on the day the first of them
 * ended, and has no point when none did.
 */
export function numbersByDay(
  tasks: readonly TaskNumbers[],
  range: TimeRange | undefined,
): DayNumbers[] {
  const days = new Map<number, TaskNumbers[]>();
  for (const t of tasks) {
    const end = terminalAt(t);
    if (end === undefined) continue;
    const day = Math.floor(end / DAY);
    const list = days.get(day);
    if (list === undefined) days.set(day, [t]);
    else list.push(t);
  }
  const ended = [...days.keys()].toSorted((a, b) => a - b);
  const first =
    range !== undefined && range.from > 0
      ? Math.floor(range.from / DAY)
      : ended[0];
  const last =
    range === undefined ? ended.at(-1) : Math.floor((range.to - 1) / DAY);
  if (first === undefined || last === undefined) return [];
  const points: DayNumbers[] = [];
  for (let day = first; day <= last; day++)
    points.push(dayNumbers(day, days.get(day) ?? []));
  return points;
}

/** The definitions of these numbers, as docs/ui.md holds them. */
export const HAND_DEFINITIONS = {
  hands:
    "Acts that only exist when something went wrong, on the tasks in the range: an answer to a gate the runtime opened at a limit (gate.opened with mode limit, such as visit-limit), a task.retried, a task.resolved by anyone but the runtime, and a task.intervened of the kinds take, push, merge, rerun, config and worktree. A push, a merge or an edit of the worktree that was told counts once with the push or merge the runtime noticed. The mean is that count divided by the tasks in the range.",
  changesOfMind:
    "Acts a person can do at any time for any reason, which the record cannot tell from a correction, on the tasks in the range: a message to a worker (message.sent), an answer at a gate the blueprint declares that sent the work back (edge.chosen marked kickback after such a gate), and a task.cancelled by anyone but the runtime. They are never counted as times it needed you and never lower the share done autonomously. The mean is that count divided by the tasks in the range.",
  notes:
    "task.intervened events of the kind note, on the tasks in the range: something written down about a task. A note is not a time it needed you. The mean is that count divided by the tasks in the range.",
  workBetweenInterrupts:
    "Mean work between interrupts (after SEMI E10): the tasks that ended in the range, divided by the interrupts among them. An interrupt is a failed task or a completed task a person stepped in on at least once. There is no value when there was no interrupt.",
  interruptsFailed:
    "Interrupts that were failures: tasks whose last terminal event in the range set the status failed, whether or not a person stepped in.",
  interruptsAssisted:
    "Interrupts that were assists: completed tasks in the range a person stepped in on, each counted once however many times it needed you.",
  days: "One point for each UTC day the range touches, over the tasks in the range that ended on that day: how many ended, completed, failed and were cancelled, how many needed you at least once, their changes of mind, the share done autonomously and the mean work between interrupts, each as defined for the range. An act counts on the day its task ended, not the day it was made. The first and the last day hold only what is inside the range; all time starts on the day the first task ended. A day on which no task ended has no share and no mean.",
} as const satisfies Record<string, string>;
