/**
 * The numbers made of a plugin's values, each worked out by hand here: every way of putting them
 * together, over one task, over none and at the edges of a range; the days and weeks of a chart,
 * the trend of a row, the split, and the tasks behind a number. A missing value is never a zero.
 */
import { describe, expect, it } from "vitest";
import {
  measureBehind,
  measureGroups,
  measureNumber,
  measurePoints,
  measureSpan,
  measureTrend,
  previousRangeOf,
  rangeOf,
  splitKey,
  taskNumbers,
  withEnded,
  type Aggregate,
  type TaskValue,
} from "../../src/numbers/index.js";

const ms = (iso: string) => Date.parse(iso);
/** Wednesday, 12:00 UTC. */
const NOW = ms("2026-03-11T12:00:00Z");
const WEEK = rangeOf("7d", NOW);

const of = (
  task: string,
  time: string,
  value: number | null,
  why?: string,
): TaskValue => ({
  task,
  at: ms(time),
  value,
  ...(why !== undefined && { why }),
});

const number = (aggregate: Aggregate, ...values: (number | null)[]) =>
  measureNumber(
    values.map((value, at) => of(`t-${at}`, "2026-03-10T10:00:00Z", value)),
    aggregate,
    WEEK,
  );

describe("the number over the tasks of a range", () => {
  // A count, a length of time in ms and money in US dollars are put together alike.
  it.each<[string, Aggregate, number[], number]>([
    ["a count, summed", "sum", [3, 0, 4], 7],
    ["a count, its median", "median", [9, 1, 2], 2],
    ["a count, the median of an even number", "median", [1, 2, 4, 9], 3],
    ["a length of time, summed", "sum", [60_000, 30_000], 90_000],
    ["a length of time, its median", "median", [60_000, 30_000, 5000], 30_000],
    ["money, summed", "sum", [1.25, 0.5, 2], 3.75],
    ["money, its median", "median", [1.25, 0.5], 0.875],
    ["a share of the tasks", "share", [1, 0, 1, 1], 0.75],
  ])("%s", (_, aggregate, values, expected) => {
    expect(number(aggregate, ...values)).toEqual({
      value: expected,
      counted: values.length,
      without: 0,
    });
  });

  it.each<[Aggregate, number]>([
    ["sum", 1],
    ["median", 1],
    ["share", 1],
  ])("%s over one task, over none, and over none with a value", (how, one) => {
    expect(number(how, 1)).toEqual({ value: one, counted: 1, without: 0 });
    expect(number(how)).toEqual({ value: null, counted: 0, without: 0 });
    expect(number(how, null, null)).toEqual({
      value: null,
      counted: 0,
      without: 2,
    });
  });

  it("leaves out a task without a value, and never takes it for a zero", () => {
    expect(number("median", 4, null, 8)).toEqual({
      value: 6,
      counted: 2,
      without: 1,
    });
    expect(number("share", 1, null)).toEqual({
      value: 1,
      counted: 1,
      without: 1,
    });
  });

  it("counts the first moment of a range and not the first of the next one", () => {
    const entries = [
      of("before", "2026-03-04T23:59:59.999Z", 1),
      of("first", "2026-03-05T00:00:00Z", 10),
      of("last", "2026-03-11T12:00:00Z", 100),
      of("after", "2026-03-11T12:00:00.001Z", 1000),
    ];
    expect(measureNumber(entries, "sum", WEEK).value).toBe(110);
    const before = previousRangeOf("7d", NOW);
    // The seven days before: 26 February to 4 March.
    expect(before && measureNumber(entries, "sum", before).value).toBe(1);
  });
});

const task = (id: string, end?: string, worker?: string) =>
  taskNumbers(id, [
    {
      type: "task.created",
      time: "2026-03-01T10:00:00Z",
      taskId: id,
    },
    ...(worker === undefined
      ? []
      : [
          {
            type: "turn.completed",
            time: "2026-03-01T10:01:00Z",
            taskId: id,
            worker,
            payload: { kind: "stage" },
          },
        ]),
    ...(end === undefined
      ? []
      : [
          {
            type: "step.committed",
            time: end,
            taskId: id,
            payload: { status: "completed" },
          },
        ]),
  ]);

describe("the tasks there is something to say of", () => {
  it("counts a task that ended without a record as one without a value, where it ended", () => {
    const entries = withEnded(
      [of("t-1", "2026-03-06T10:00:00Z", 5)],
      [
        task("t-1", "2026-03-09T10:00:00Z"),
        task("t-2", "2026-03-10T10:00:00Z"),
        task("t-3"),
        task("t-4", "2026-03-02T10:00:00Z"),
      ],
    );
    expect(measureNumber(entries, "sum", WEEK)).toEqual({
      value: 5,
      counted: 1,
      without: 1,
    });
  });
});

describe("the days of a chart", () => {
  const entries = [
    // Before the range: in the rolling week of its first day alone.
    of("t-0", "2026-03-04T10:00:00Z", 0),
    of("t-1", "2026-03-05T10:00:00Z", 1),
    of("t-2", "2026-03-05T11:00:00Z", 1),
    of("t-3", "2026-03-11T10:00:00Z", 0),
    of("t-4", "2026-03-11T10:00:00Z", null),
  ];

  it("has each day of the range, the empty ones without a value", () => {
    const over = measureSpan([entries], WEEK);
    expect(over.step).toBe("day");
    const points = measurePoints(entries, "share", WEEK, over);
    expect(points.map(({ day, value }) => [day, value])).toEqual([
      ["2026-03-05", 1],
      ["2026-03-06", null],
      ["2026-03-07", null],
      ["2026-03-08", null],
      ["2026-03-09", null],
      ["2026-03-10", null],
      ["2026-03-11", 0],
    ]);
    expect(points[0]?.rolling).toBeCloseTo(2 / 3);
    expect(points[5]?.rolling).toBeCloseTo(2 / 3);
    // 5 to 11 March: two of three.
    expect(points[6]?.rolling).toBeCloseTo(2 / 3);
  });

  it("has a point for each week from Monday on when the range is long", () => {
    const all = rangeOf("all", NOW);
    const long = [
      of("t-1", "2025-11-05T10:00:00Z", 2),
      of("t-2", "2025-11-09T10:00:00Z", 3),
      of("t-3", "2026-03-11T10:00:00Z", 7),
    ];
    const over = measureSpan([long], all);
    expect(over.step).toBe("week");
    const points = measurePoints(long, "sum", all, over);
    expect(points[0]).toEqual({ day: "2025-11-03", value: 5, rolling: 5 });
    expect(points.at(-1)).toEqual({ day: "2026-03-09", value: 7, rolling: 7 });
    expect(points).toHaveLength(19);
    expect(points[1]?.value).toBeNull();
  });

  it("has none for all time when no task was ever counted", () => {
    const all = rangeOf("all", NOW);
    expect(measurePoints([], "sum", all, measureSpan([[]], all))).toEqual([]);
  });
});

describe("the trend of a row", () => {
  it("has the days of a short range, and seven days a point of a longer one", () => {
    const entries = [
      of("t-1", "2026-03-05T10:00:00Z", 1),
      of("t-2", "2026-03-04T10:00:00Z", 10),
      of("t-3", "2026-02-26T10:00:00Z", 100),
      of("t-4", "2026-02-10T10:00:00Z", 1000),
    ];
    const trend = (kind: "7d" | "30d") => {
      const range = rangeOf(kind, NOW);
      const over = measureSpan([entries], range);
      return measureTrend(entries, "sum", range, over);
    };
    expect(trend("7d")).toEqual([1, null, null, null, null, null, null]);
    // 30 days end on 11 March: 5–11, 26 February–4 March, 19–25 and 12–18; two are left over.
    expect(trend("30d")).toEqual([null, null, 110, 1]);
  });
});

describe("the split and the tasks behind a number", () => {
  const entries = [
    of("t-1", "2026-03-06T10:00:00Z", 2),
    of("t-2", "2026-03-07T10:00:00Z", 5),
    of("t-3", "2026-03-08T10:00:00Z", null, "the task waits"),
    of("t-4", "2026-03-08T10:00:00Z", 1),
    of("t-5", "2026-02-08T10:00:00Z", 50),
  ];
  const tasks = new Map(
    [
      task("t-1", undefined, "fast"),
      task("t-2", undefined, "slow"),
      task("t-3", undefined, "fast"),
    ].map((one) => [one.taskId, one]),
  );
  const keyOf = (entry: TaskValue) => splitKey(tasks.get(entry.task), "worker");

  it("gives each group its own number, and together they are the whole", () => {
    const groups = measureGroups(entries, "sum", WEEK, {
      keyOf,
      over: measureSpan([entries], WEEK),
    });
    expect(
      Object.fromEntries(
        groups.map(({ key, value, counted, without }) => [
          key,
          [value, counted, without],
        ]),
      ),
    ).toEqual({
      fast: [2, 1, 1],
      slow: [5, 1, 0],
      "not recorded": [1, 1, 0],
    });
    const sum = groups.reduce((total, { value }) => total + (value ?? 0), 0);
    expect(sum).toBe(measureNumber(entries, "sum", WEEK).value);
  });

  it("lists the tasks behind it, the largest value first, then those left out", () => {
    const behind = measureBehind(entries, WEEK);
    expect(behind.map(({ task: id, value }) => [id, value])).toEqual([
      ["t-2", 5],
      ["t-1", 2],
      ["t-4", 1],
      ["t-3", null],
    ]);
    expect(behind.at(-1)?.why).toBe("the task waits");
  });
});
