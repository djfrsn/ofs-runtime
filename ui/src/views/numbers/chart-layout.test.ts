import { expect, test } from "vitest";
import {
  barLayout,
  niceCeiling,
  shortLabel,
  stackLayout,
  tickIntervals,
} from "./chart-layout.ts";

test("the axis ends on a round number at or above the highest value", () => {
  expect(niceCeiling(0)).toBe(1);
  expect(niceCeiling(-3)).toBe(1);
  expect(niceCeiling(Number.NaN)).toBe(1);
  expect(niceCeiling(1)).toBe(1);
  expect(niceCeiling(3)).toBe(5);
  expect(niceCeiling(6)).toBe(10);
  expect(niceCeiling(11)).toBe(20);
  expect(niceCeiling(0.1 + 0.2)).toBe(0.5);
  expect(niceCeiling(0.30000000000000004 * 10)).toBe(5);
  expect(niceCeiling(9.9999999999)).toBe(10);
});

test("every tick of a count axis is a whole number", () => {
  expect(tickIntervals(1)).toBe(1);
  expect(tickIntervals(2)).toBe(2);
  expect(tickIntervals(5)).toBe(5);
  expect(tickIntervals(10)).toBe(5);
  expect(tickIntervals(20)).toBe(5);
  expect(tickIntervals(100)).toBe(5);
  expect(tickIntervals(0.5)).toBe(1);
});

test("a long label is cut with an ellipsis, a short one is kept", () => {
  expect(shortLabel("rm")).toBe("rm");
  expect(shortLabel("abcdefghij", 5)).toBe("abcd…");
  expect(shortLabel("abcde", 5)).toBe("abcde");
});

test("bars: one row per count, in the given order, scaled to the axis", () => {
  const chart = barLayout([
    { key: "implement", label: "implement", value: 3 },
    { key: "plan", label: "plan", value: 1 },
  ]);
  expect(chart.max).toBe(5);
  expect(chart.width).toBe(640);
  expect(chart.plot).toEqual({ x: 168, y: 8, width: 416, height: 52 });
  expect(chart.height).toBe(86);
  expect(chart.rows.map((row) => row.key)).toEqual(["implement", "plan"]);
  const [first, second] = chart.rows;
  expect(first?.y).toBe(14);
  expect(second?.y).toBe(40);
  expect(first?.segments).toEqual([
    { series: 0, value: 3, x: 168, width: 249.6 },
  ]);
  expect(second?.segments[0]?.width).toBeCloseTo(83.2);
  expect(first?.total).toBe(3);
  expect(first?.valueX).toBeCloseTo(168 + 249.6 + 6);
  expect(chart.ticks.map((tick) => tick.value)).toEqual([0, 1, 2, 3, 4, 5]);
  expect(chart.ticks.map((tick) => tick.at)).toEqual([
    168, 251.2, 334.4, 417.6, 500.8, 584,
  ]);
  expect(chart.missing).toEqual([]);
});

test("a value the log did not report is not drawn as zero: it is listed as missing", () => {
  const chart = barLayout([
    { key: "a", label: "a", value: null },
    { key: "b", label: "b", value: 2 },
  ]);
  expect(chart.rows.map((row) => row.key)).toEqual(["b"]);
  expect(chart.missing).toEqual(["a"]);
  expect(chart.max).toBe(2);
});

test("stacks: the parts of a row lie end to end, and the row's value is their sum", () => {
  const chart = stackLayout(
    [
      { key: "claude-code", label: "claude-code", parts: [3, 1, 1] },
      { key: "codex", label: "codex", parts: [2, 0, 0] },
      { key: "x", label: "x", parts: [1, null, 0] },
    ],
    400,
  );
  expect(chart.max).toBe(5);
  expect(chart.plot.width).toBe(176);
  const [first, second] = chart.rows;
  expect(first?.segments.map((s) => [s.series, s.value, s.x, s.width])).toEqual(
    [
      [0, 3, 168, 105.6],
      [1, 1, 273.6, 35.2],
      [2, 1, 308.8, 35.2],
    ],
  );
  expect(first?.total).toBe(5);
  expect(second?.total).toBe(2);
  expect(chart.missing).toEqual(["x"]);
});

test("a chart with no row keeps a plot one row high and an axis from 0 to 1", () => {
  const chart = barLayout([]);
  expect(chart.rows).toEqual([]);
  expect(chart.plot.height).toBe(26);
  expect(chart.max).toBe(1);
  expect(chart.ticks.map((tick) => tick.value)).toEqual([0, 1]);
});

test("a narrow width still leaves the plot a width", () => {
  expect(barLayout([], 10).plot.width).toBe(1);
});
