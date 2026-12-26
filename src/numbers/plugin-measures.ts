/**
 * The numbers of a plugin's measure (docs/plugins.md, "Measures"): the plugin supplies a value for
 * each task, and everything a page shows is made of those here, by the rules of the runtime's own
 * measures: the ranges and the UTC days of `range.ts`, the median of `stats.ts`, the split of
 * `report.ts` and the seven days a rolling share looks back over of `hands.ts`.
 *
 * A task is counted at one time: the one its record says, or, when it has no record, the time it
 * ended. A task that has no value there is left out of the number and named among those without
 * one. It is never a zero, and neither is a number over no task: that is null.
 */
import { WEEK_DAYS } from "./hands.js";
import {
  dayName,
  dayOf,
  daySpan,
  inRange,
  startOf,
  type TimeRange,
} from "./range.js";
import { NOT_RECORDED, splitKeyOf, type SplitKind } from "./report.js";
import { startOfWeek } from "./spend-report.js";
import { median } from "./stats.js";
import { terminalAt } from "./facts.js";
import type { TaskNumbers } from "./task-numbers.js";

/** How the values of tasks become one number. The value of a share is 1 or 0. */
export type Aggregate = "sum" | "median" | "share";

/** What is known of a measure for one task. */
export interface TaskValue {
  readonly task: string;
  /** When it is counted, in ms. */
  readonly at: number;
  /** Null when the plugin gave none. */
  readonly value: number | null;
  /** Why there is none, in the plugin's words. */
  readonly why?: string;
}

/** A number over some tasks. */
export interface MeasureNumber {
  /** Null when no task has a value. */
  readonly value: number | null;
  /** How many tasks it is made of. */
  readonly counted: number;
  /** How many were left out of it: they have no value. */
  readonly without: number;
}

/** A day or a week of a range. */
export interface MeasurePoint {
  /** The day, `2026-03-01`; of a week its Monday. */
  readonly day: string;
  /** Over the tasks of the range that are counted in it. */
  readonly value: number | null;
  /** Over the seven days that end with it, those before the range included. */
  readonly rolling: number | null;
}

/** The tasks that share a worker, a model or an adapter. */
export interface MeasureGroup extends MeasureNumber {
  readonly key: string;
  readonly trend: (number | null)[];
}

const byAggregate = {
  sum: (values: readonly number[]) =>
    values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0),
  median,
  share: (values: readonly number[]) =>
    values.length === 0
      ? null
      : values.filter((value) => value > 0).length / values.length,
} satisfies Record<Aggregate, (values: readonly number[]) => number | null>;

const valuesOf = (entries: readonly TaskValue[]): number[] =>
  entries.flatMap(({ value }) => (value === null ? [] : [value]));

const together = (aggregate: Aggregate, entries: readonly TaskValue[]) =>
  byAggregate[aggregate](valuesOf(entries));

const within = (entries: readonly TaskValue[], range: TimeRange) =>
  entries.filter(({ at }) => inRange(at, range));

/**
 * Every task there is something to say of: those with a record, and those that ended and have none.
 * `records` holds one entry for each task that has a record of the measure.
 */
export function withEnded(
  records: readonly TaskValue[],
  tasks: Iterable<TaskNumbers>,
): TaskValue[] {
  const known = new Set(records.map(({ task }) => task));
  const entries = [...records];
  for (const task of tasks) {
    const at = terminalAt(task);
    if (at !== undefined && !known.has(task.taskId))
      entries.push({ task: task.taskId, at, value: null });
  }
  return entries;
}

/** The number over the tasks counted in a range. */
export function measureNumber(
  entries: readonly TaskValue[],
  aggregate: Aggregate,
  range: TimeRange,
): MeasureNumber {
  const inside = within(entries, range);
  const values = valuesOf(inside);
  return {
    value: byAggregate[aggregate](values),
    counted: values.length,
    without: inside.length - values.length,
  };
}

function grouped<K>(
  entries: readonly TaskValue[],
  keyOf: (entry: TaskValue) => K,
): Map<K, TaskValue[]> {
  const groups = new Map<K, TaskValue[]>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [entry]);
    else list.push(entry);
  }
  return groups;
}

/** The entries by the UTC day each is counted on, and those of some days in a row. */
function byDay(entries: readonly TaskValue[]) {
  const days = grouped(entries, ({ at }) => dayOf(at));
  return {
    days,
    from: (first: number, count: number): TaskValue[] =>
      Array.from(
        { length: count },
        (_, at) => days.get(first + at) ?? [],
      ).flat(),
  };
}

/** The days a range touches; for all time those since the first task that is counted. */
const spanOf = (entries: readonly TaskValue[], range: TimeRange) =>
  daySpan(
    range,
    within(entries, range).map(({ at }) => dayOf(at)),
  );

/** A chart of more days than this has a point for each week, from Monday on. */
const MOST_DAYS = 92;

/** The days the charts and trends of a tab are over: the same for each of its measures. */
export interface Span {
  readonly step: "day" | "week";
  /** The first and the last day; undefined when all time holds no task. */
  readonly span: { first: number; last: number } | undefined;
}

/** The days the range touches, and whether a chart of them has a point for each day or each week. */
export function measureSpan(
  measures: readonly (readonly TaskValue[])[],
  range: TimeRange,
): Span {
  const span = spanOf(measures.flat(), range);
  const days = span === undefined ? 0 : span.last - span.first + 1;
  return { step: days > MOST_DAYS ? "week" : "day", span };
}

/** One point for each day, or each week, of `over`, oldest first. */
export function measurePoints(
  entries: readonly TaskValue[],
  aggregate: Aggregate,
  range: TimeRange,
  { step, span }: Span,
): MeasurePoint[] {
  if (span === undefined) return [];
  const inside = byDay(within(entries, range));
  const all = byDay(entries.filter(({ at }) => at < range.to));
  const size = step === "day" ? 1 : WEEK_DAYS;
  const first =
    step === "day" ? span.first : dayOf(startOfWeek(startOf(span.first), 0));
  const points: MeasurePoint[] = [];
  for (let at = first; at <= span.last; at += size)
    points.push({
      day: dayName(at),
      value: together(aggregate, inside.from(at, size)),
      rolling: together(aggregate, all.from(at + size - WEEK_DAYS, WEEK_DAYS)),
    });
  return points;
}

/** A trend of more days than this has a point for each seven days. */
const TREND_DAYS = 14;

/**
 * The line of a row, oldest first: the value of each day of a short range, and of a longer one that
 * of each seven days, counted back from its last day; what is left over at its start is not drawn.
 */
export function measureTrend(
  entries: readonly TaskValue[],
  aggregate: Aggregate,
  range: TimeRange,
  { span }: Span,
): (number | null)[] {
  if (span === undefined) return [];
  const days = byDay(within(entries, range));
  const count = span.last - span.first + 1;
  const size = count > TREND_DAYS ? WEEK_DAYS : 1;
  return Array.from({ length: Math.floor(count / size) }, (_, back) =>
    together(aggregate, days.from(span.last + 1 - (back + 1) * size, size)),
  ).toReversed();
}

/** What a task is split by: its worker, model or adapter as the runtime's own numbers have it. */
export const splitKey = (task: TaskNumbers | undefined, split: SplitKind) =>
  task === undefined ? NOT_RECORDED : splitKeyOf(task, split);

/** The number of each group of a split in the range, the one of the most tasks first. */
export function measureGroups(
  entries: readonly TaskValue[],
  aggregate: Aggregate,
  range: TimeRange,
  by: {
    readonly keyOf: (entry: TaskValue) => string;
    readonly over: Span;
  },
): MeasureGroup[] {
  return [...grouped(within(entries, range), by.keyOf)]
    .map(([key, own]) => ({
      key,
      ...measureNumber(own, aggregate, range),
      trend: measureTrend(own, aggregate, range, by.over),
    }))
    .toSorted((a, b) => b.counted - a.counted || a.key.localeCompare(b.key));
}

/**
 * The tasks behind a number: those with a value, the largest first, whose values make the number,
 * and after them those that were left out.
 */
export const measureBehind = (
  entries: readonly TaskValue[],
  range: TimeRange,
): TaskValue[] =>
  within(entries, range).toSorted(
    (a, b) =>
      (b.value ?? -1) - (a.value ?? -1) ||
      b.at - a.at ||
      a.task.localeCompare(b.task),
  );
