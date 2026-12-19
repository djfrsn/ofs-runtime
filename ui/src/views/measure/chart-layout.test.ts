import { expect, test } from "vitest";
import { chartLayout, niceCeiling } from "./chart-layout.ts";

test("a round ceiling is 1, 2 or 5 times a power of ten, at or above the value", () => {
  expect(niceCeiling(0)).toBe(1);
  expect(niceCeiling(Number.NaN)).toBe(1);
  expect(niceCeiling(0.0391)).toBe(0.05);
  expect(niceCeiling(0.013)).toBe(0.02);
  expect(niceCeiling(0.1 + 0.2)).toBe(0.5);
  expect(niceCeiling(0.3)).toBe(0.5);
  expect(niceCeiling(7)).toBe(10);
  expect(niceCeiling(1)).toBe(1);
});

test("the chart keeps 0 to 100% and puts each point where its cost and rate say", () => {
  const layout = chartLayout([
    { configuration: "a", costUsd: 0.04, passRate: 1, ran: 2 },
    { configuration: "b", costUsd: 0.01, passRate: 0.5, ran: 2 },
  ]);
  expect(layout.costMax).toBe(0.05);
  expect(layout.yTicks.map((t) => t.label)).toEqual([
    "0%",
    "25%",
    "50%",
    "75%",
    "100%",
  ]);
  expect(layout.xTicks.map((t) => t.label)).toEqual([
    "$0.0000",
    "$0.0125",
    "$0.0250",
    "$0.0375",
    "$0.0500",
  ]);
  const [a, b] = layout.points;
  expect(a?.y).toBe(layout.plot.y);
  expect(b?.y).toBe(layout.plot.y + layout.plot.height / 2);
  expect(a?.x).toBeCloseTo(layout.plot.x + layout.plot.width * 0.8);
  expect(layout.points.map((p) => p.configuration)).toEqual(["a", "b"]);
});

test("a larger cost has fewer decimals on the axis, and a rate past the ends is held in", () => {
  expect(
    chartLayout([
      { configuration: "a", costUsd: 3, passRate: 2, ran: 1 },
    ]).xTicks.at(-1)?.label,
  ).toBe("$5.00");
  const big = chartLayout([
    { configuration: "a", costUsd: 30, passRate: -1, ran: 1 },
  ]);
  expect(big.xTicks.at(-1)?.label).toBe("$50");
  expect(big.points[0]?.y).toBe(big.plot.y + big.plot.height);
  expect(chartLayout([]).costMax).toBe(1);
});
