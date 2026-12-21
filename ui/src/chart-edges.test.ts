// @vitest-environment node
/**
 * Two edges of the Measure chart's layout: a cost that is already round ends the axis, and a run
 * whose one configuration cost nothing still lays out, with no division by zero.
 */
import { expect, test } from "vitest";
import { niceCeiling, pointLayout } from "./kit/chart-layout.ts";
import { COST_AXES } from "./views/measure/cost-chart.tsx";

test("a round cost lands on the last tick instead of just past it", () => {
  expect(niceCeiling(0.0177 + 0.0214)).toBe(0.05);
  expect(niceCeiling(0.05)).toBe(0.05);
  expect(niceCeiling(0.2)).toBe(0.2);
  expect(niceCeiling(5)).toBe(5);
});

test("a single point that cost nothing lays out at the start of the cost axis", () => {
  const chart = pointLayout(
    [{ key: "only", label: "only", x: 0, y: 1 }],
    COST_AXES,
  );
  expect(chart.xMax).toBe(1);
  const [only] = chart.points;
  expect(Number.isFinite(only?.x ?? Number.NaN)).toBe(true);
  expect(only?.x).toBe(chart.plot.x);
  expect(only?.y).toBe(chart.plot.y);
});
