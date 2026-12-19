/**
 * The Measure view's chart layout as a pure function: the same points always give the same
 * numbers, every point lands inside the plot, the pass-rate axis is always the whole of 0 to 100%,
 * and a run whose costs are all zero (or has one point only) still lays out.
 */
import { describe, expect, it } from "vitest";
import type { BenchChartPointView } from "../../src/ui/server/api-types.js";
import { chartLayout, niceCeiling } from "../../src/ui/web/chart-layout.js";

const point = (
  configuration: string,
  costUsd: number,
  passRate: number,
): BenchChartPointView => ({ configuration, costUsd, passRate, ran: 2 });

const POINTS = [
  point("careful", 0.0391, 1),
  point("thrifty", 0.0135, 0.5),
  point("bargain", 0.004, 0),
];

describe("the chart layout", () => {
  it("is the same on every call", () => {
    expect(chartLayout(POINTS)).toEqual(chartLayout(POINTS));
  });

  it("keeps the order of the points, so the drawing and the table read the same way", () => {
    expect(chartLayout(POINTS).points.map((p) => p.configuration)).toEqual([
      "careful",
      "thrifty",
      "bargain",
    ]);
  });

  it("puts every point inside the plot, cost to the right and a higher pass rate higher up", () => {
    const layout = chartLayout(POINTS);
    for (const p of layout.points) {
      expect(p.x).toBeGreaterThanOrEqual(layout.plot.x);
      expect(p.x).toBeLessThanOrEqual(layout.plot.x + layout.plot.width);
      expect(p.y).toBeGreaterThanOrEqual(layout.plot.y);
      expect(p.y).toBeLessThanOrEqual(layout.plot.y + layout.plot.height);
    }
    const [careful, thrifty, bargain] = layout.points;
    expect((careful?.x ?? 0) > (thrifty?.x ?? 0)).toBe(true);
    expect((careful?.y ?? 0) < (thrifty?.y ?? 0)).toBe(true);
    // A pass rate of 0 sits on the baseline, not off the chart.
    expect(bargain?.y).toBe(layout.plot.y + layout.plot.height);
  });

  it("spans the whole of 0 to 100% on the pass-rate axis, whatever the points are", () => {
    for (const points of [POINTS, [point("one", 0.01, 0.5)], []]) {
      const layout = chartLayout(points);
      expect(layout.yTicks.map((t) => t.label)).toEqual([
        "0%",
        "25%",
        "50%",
        "75%",
        "100%",
      ]);
      expect(layout.yTicks[0]?.at).toBe(layout.plot.y + layout.plot.height);
      expect(layout.yTicks[4]?.at).toBe(layout.plot.y);
    }
  });

  it("runs the cost axis from zero to a round number at or above the highest cost", () => {
    const layout = chartLayout(POINTS);
    expect(layout.costMax).toBe(0.05);
    expect(layout.xTicks.map((t) => t.label)).toEqual([
      "$0.0000",
      "$0.0125",
      "$0.0250",
      "$0.0375",
      "$0.0500",
    ]);
    expect(layout.xTicks[0]?.at).toBe(layout.plot.x);
    expect(layout.xTicks[4]?.at).toBe(layout.plot.x + layout.plot.width);
  });

  it("a single point and costs that are all zero still lay out, with no division by zero", () => {
    const single = chartLayout([point("only", 0, 1)]);
    expect(single.costMax).toBe(1);
    expect(Number.isFinite(single.points[0]?.x ?? NaN)).toBe(true);
    expect(single.points[0]?.x).toBe(single.plot.x);
    expect(chartLayout([]).points).toEqual([]);
  });

  it("a round cost lands on the last tick instead of just past it", () => {
    // 0.0177 + 0.0214 is 0.039100000000000003 in binary floating point.
    expect(niceCeiling(0.0177 + 0.0214)).toBe(0.05);
    expect(niceCeiling(0.05)).toBe(0.05);
    expect(niceCeiling(0.2)).toBe(0.2);
    expect(niceCeiling(3)).toBe(5);
    expect(niceCeiling(0)).toBe(1);
    expect(niceCeiling(-1)).toBe(1);
    expect(niceCeiling(NaN)).toBe(1);
  });

  it("takes the size it is given", () => {
    const layout = chartLayout(POINTS, { width: 400, height: 200 });
    expect([layout.width, layout.height]).toEqual([400, 200]);
    expect(layout.plot.width).toBeGreaterThan(0);
    expect(layout.plot.height).toBeGreaterThan(0);
  });
});
