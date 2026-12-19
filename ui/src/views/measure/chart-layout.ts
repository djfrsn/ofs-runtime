/**
 * The layout of the cost-against-pass-rate chart, ported from `src/ui/web/chart-layout.ts`: a
 * pure function from the points the server sends to coordinates in a fixed viewBox. No DOM, no
 * clock, no randomness, so the same run always draws the same way.
 *
 * The pass-rate axis is always the whole of 0 to 100%, because a share has a known range and a
 * stretched one invites a reader to see a difference that is not there. The cost axis runs from 0
 * to a round number at or above the highest cost. A configuration with no reported cost is not a
 * point at all: the server leaves it out, and the view lists it under the chart.
 */
import type { BenchChartPointView } from "../../../../src/ui/web/api-types.ts";

interface PlacedPoint {
  readonly configuration: string;
  readonly costUsd: number;
  readonly passRate: number;
  /** Centre of the mark, in viewBox units. */
  readonly x: number;
  readonly y: number;
}

interface AxisTick {
  readonly value: number;
  /** Position along the axis, in viewBox units. */
  readonly at: number;
  readonly label: string;
}

interface PlotArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ChartLayout {
  readonly width: number;
  readonly height: number;
  /** The drawing area inside the axes. */
  readonly plot: PlotArea;
  /** Cost, left to right. */
  readonly xTicks: readonly AxisTick[];
  /** Pass rate, bottom to top. */
  readonly yTicks: readonly AxisTick[];
  readonly points: readonly PlacedPoint[];
  /** The highest cost the x axis reaches. */
  readonly costMax: number;
}

const PAD = { top: 16, right: 24, bottom: 44, left: 64 };
/** Ticks on each axis, besides the one at zero. */
const INTERVALS = 4;
const WIDTH = 560;
const HEIGHT = 300;

/** A round number at or above `value`: 1, 2 or 5 times a power of ten. */
export function niceCeiling(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5]) {
    const candidate = step * power;
    // Floating-point sums (a cost is a sum of costs) land just above a round number by 1e-17.
    if (candidate >= value - value * 1e-9) return candidate;
  }
  return 10 * power;
}

/** A cost on the axis: enough decimals to tell two ticks apart. */
function costTick(value: number, max: number): string {
  const digits = max < 0.1 ? 4 : max < 10 ? 2 : 0;
  return `$${value.toFixed(digits)}`;
}

function clampShare(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * Places every point in a viewBox of 560 by 300. The order of the points is kept, so the drawing
 * follows the same order as the text table beside it.
 */
export function chartLayout(
  points: readonly BenchChartPointView[],
): ChartLayout {
  const plot: PlotArea = {
    x: PAD.left,
    y: PAD.top,
    width: WIDTH - PAD.left - PAD.right,
    height: HEIGHT - PAD.top - PAD.bottom,
  };
  const costMax = niceCeiling(Math.max(0, ...points.map((p) => p.costUsd)));
  const xTicks: AxisTick[] = [];
  const yTicks: AxisTick[] = [];
  for (let i = 0; i <= INTERVALS; i += 1) {
    const share = i / INTERVALS;
    const cost = costMax * share;
    xTicks.push({
      value: cost,
      at: plot.x + plot.width * share,
      label: costTick(cost, costMax),
    });
    yTicks.push({
      value: share,
      at: plot.y + plot.height * (1 - share),
      label: `${Math.round(share * 100)}%`,
    });
  }
  const placed = points.map(
    (point): PlacedPoint => ({
      configuration: point.configuration,
      costUsd: point.costUsd,
      passRate: point.passRate,
      x: plot.x + plot.width * clampShare(point.costUsd / costMax),
      y: plot.y + plot.height * (1 - clampShare(point.passRate)),
    }),
  );
  return {
    width: WIDTH,
    height: HEIGHT,
    plot,
    xTicks,
    yTicks,
    points: placed,
    costMax,
  };
}
