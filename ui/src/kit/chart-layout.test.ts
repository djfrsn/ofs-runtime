// @vitest-environment node
import { expect, test } from "vitest";
import {
  barLayout,
  niceCeiling,
  pointLayout,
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
  expect(niceCeiling(7)).toBe(10);
  expect(niceCeiling(11)).toBe(20);
  expect(niceCeiling(0.0391)).toBe(0.05);
  expect(niceCeiling(0.013)).toBe(0.02);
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
  expect(chart.ticks.map((tick) => tick.label)).toEqual([
    "0",
    "1",
    "2",
    "3",
    "4",
    "5",
  ]);
  expect(chart.ticks.map((tick) => tick.at)).toEqual([
    168, 251.2, 334.4, 417.6, 500.8, 584,
  ]);
  expect(chart.missing).toEqual([]);
});

test("a value that was not reported is not drawn as zero: it is listed as missing", () => {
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
      { key: "codex", label: "codex", parts: [2, 0, 0], total: 7 },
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
  expect(second?.total).toBe(7);
  expect(chart.missing).toEqual(["x"]);
});

test("a chart with no row keeps a plot one row high and an axis from 0 to 1", () => {
  const chart = barLayout([]);
  expect(chart.rows).toEqual([]);
  expect(chart.plot.height).toBe(26);
  expect(chart.max).toBe(1);
  expect(chart.ticks.map((tick) => tick.value)).toEqual([0, 1]);
  expect(barLayout([], 10).plot.width).toBe(1);
});

const money = (value: number, max: number) =>
  `$${value.toFixed(max < 10 ? 2 : 0)}`;
const share = (value: number) => `${Math.round(value * 100)}%`;

test("points: a known range stays whole, the other ends on a round number, order is kept", () => {
  const chart = pointLayout(
    [
      { key: "a", label: "a", x: 0.04, y: 1 },
      { key: "b", label: "b", x: 0.01, y: 0.5, series: 1 },
    ],
    { xTick: money, yTick: share, yMax: 1 },
  );
  expect(chart.xMax).toBe(0.05);
  expect(chart.yMax).toBe(1);
  expect(chart.plot).toEqual({ x: 64, y: 16, width: 472, height: 240 });
  expect(chart.yTicks.map((t) => t.label)).toEqual([
    "0%",
    "25%",
    "50%",
    "75%",
    "100%",
  ]);
  expect(chart.xTicks.map((t) => t.label)).toEqual([
    "$0.00",
    "$0.01",
    "$0.03",
    "$0.04",
    "$0.05",
  ]);
  const [a, b] = chart.points;
  expect(a?.key).toBe("a");
  expect(a?.x).toBeCloseTo(64 + 472 * 0.8);
  expect(a?.y).toBe(16);
  expect(a?.series).toBe(0);
  expect(b?.y).toBe(16 + 120);
  expect(b?.series).toBe(1);
  expect(b?.value).toEqual({ x: 0.01, y: 0.5 });
});

test("a point with a value not reported is left out and listed; one out of range sits on the edge", () => {
  const chart = pointLayout(
    [
      { key: "none", label: "none", x: null, y: 0.5 },
      { key: "low", label: "low", x: 30, y: -1 },
      { key: "gap", label: "gap", x: 2, y: null },
    ],
    { xTick: money, yTick: share, yMax: 1, width: 400, height: 200 },
  );
  expect(chart.missing).toEqual(["none", "gap"]);
  expect(chart.points.map((p) => p.key)).toEqual(["low"]);
  expect(chart.xTicks.at(-1)?.label).toBe("$50");
  expect(chart.points[0]?.y).toBe(chart.plot.y + chart.plot.height);
  expect(chart.width).toBe(400);
});

test("without a known range, the y axis ends on a round number too", () => {
  const chart = pointLayout([{ key: "a", label: "a", x: 1, y: 7 }], {
    xTick: money,
    yTick: (v) => String(v),
  });
  expect(chart.yMax).toBe(10);
  expect(pointLayout([], { xTick: money, yTick: share }).xMax).toBe(1);
});
