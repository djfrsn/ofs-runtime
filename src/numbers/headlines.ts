/**
 * The three numbers the Dashboard leads with, over the last 30 days: what a merged pull request
 * cost, how many there were, and the median time to completion. Each is the number of the same name
 * on the Metrics page, made by the same functions (`spend-report.ts`, `completion-times.ts`), with a
 * line over the days. Pure functions of what the indexes folded.
 */
import { completionTimes } from "./completion-times.js";
import type { TaskFacts } from "./facts.js";
import { inRange, rangeOf, type TimeRange } from "./range.js";
import {
  isMerged,
  tasksCost,
  type SpendTask,
  type TasksCost,
} from "./spend-report.js";
import type { TaskSpend } from "./spend.js";
import { median } from "./stats.js";
import { terminalAt } from "./task-numbers.js";

const DAY = 86_400_000;
/** How many days each point of a line looks back over, its own included. */
const POINT_DAYS = 7;

/** The three numbers, and the same three for each day of the range. */
export interface Headlines {
  /** The merged pull requests, by the number of their tasks. */
  shipped: number;
  /** What each of them cost, and the sum behind it, which says what no turn reported. */
  mergedCost: Pick<TasksCost, "each" | "cost">;
  /** Milliseconds; null when no task completed, or none has a time. */
  medianMs: number | null;
  /** Completed tasks: tells a median of nothing from one that was not recorded. */
  completed: number;
  /** One for each calendar day of the range, oldest first: over the seven days that end with it. */
  days: {
    shipped: number;
    mergedCost: number | null;
    medianMs: number | null;
  }[];
}

export const HEADLINE_DEFINITIONS = {
  headlineLine:
    "The line has a point for each of the last 30 days: the number over the seven days that end with that day. Where nothing was merged or completed in those seven days, a cost or a time has a gap, and Shipped is 0.",
} as const satisfies Record<string, string>;

/** A completed task near enough to the range to count in it or in its line. */
export interface HeadlineTask {
  readonly at: number;
  readonly ms: number | undefined;
  /** Set for a merged pull request: what its spend is read from. */
  readonly merged?: SpendTask;
}

export interface HeadlineOptions {
  now: number;
  offsetMinutes: number;
}

/** The tasks the numbers and their lines are made of, from what the two indexes hold of each. */
export function headlineTasks(
  facts: Iterable<TaskFacts>,
  spendOf: (taskId: string) => TaskSpend | undefined,
  { now, offsetMinutes }: HeadlineOptions,
): HeadlineTask[] {
  const range = rangeOf("30d", now, offsetMinutes);
  const near = { from: range.from - (POINT_DAYS - 1) * DAY, to: range.to };
  const found: HeadlineTask[] = [];
  for (const task of facts) {
    const at = terminalAt(task);
    if (task.status !== "completed" || at === undefined || !inRange(at, near))
      continue;
    const ms = completionTimes([task])[0]?.ms;
    const spend = spendOf(task.taskId);
    const spent = spend && {
      spend,
      visits: {},
      ended: { status: task.status, at },
    };
    found.push(
      spent !== undefined && isMerged(spent)
        ? { at, ms, merged: spent }
        : { at, ms },
    );
  }
  return found;
}

const mergedOf = (tasks: readonly HeadlineTask[]) =>
  tasks.flatMap(({ merged }) => (merged === undefined ? [] : [merged]));

const medianOf = (tasks: readonly HeadlineTask[]) =>
  median(tasks.flatMap(({ ms }) => (ms === undefined ? [] : [ms])));

function pointOf(
  tasks: readonly HeadlineTask[],
  range: TimeRange,
): Headlines["days"][number] {
  const within = tasks.filter(({ at }) => inRange(at, range));
  const merged = mergedOf(within);
  return {
    shipped: merged.length,
    mergedCost: tasksCost(merged).each,
    medianMs: medianOf(within),
  };
}

/** The three numbers over some of those tasks: of one factory, or of all together. */
export function headlinesOf(
  tasks: readonly HeadlineTask[],
  { now, offsetMinutes }: HeadlineOptions,
): Headlines {
  const range = rangeOf("30d", now, offsetMinutes);
  const inside = tasks.filter(({ at }) => inRange(at, range));
  const merged = mergedOf(inside);
  const { each, cost } = tasksCost(merged);
  const days: Headlines["days"] = [];
  for (let day = range.from; day < range.to; day += DAY)
    days.push(
      pointOf(tasks, {
        from: day - (POINT_DAYS - 1) * DAY,
        to: Math.min(day + DAY, range.to),
      }),
    );
  return {
    shipped: merged.length,
    mergedCost: { each, cost },
    medianMs: medianOf(inside),
    completed: inside.length,
    days,
  };
}
