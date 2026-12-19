/**
 * The layout of the Measure view's cost-against-pass-rate chart: a pure function from the points
 * the server sends to coordinates in a fixed viewBox. No DOM, no measurement, no dependency, no
 * clock and no randomness, so the same run always draws the same way and the function can be
 * tested on its own (`test/ui/chart-layout.test.ts`).
 *
 * The pass-rate axis is always the whole of 0 to 100%, because a share has a known range and a
 * stretched one invites a reader to see a difference that is not there. The cost axis runs from 0
 * to a round number at or above the highest cost, so the bars of two runs can be compared by eye.
 * A configuration with no reported cost is not a point at all: `costAgainstPassRate`
 * (`src/numbers/measure.ts`) leaves it out, and the view lists it under the chart.
 */
import type { BenchChartPointView } from "../server/api-types.js";

export interface PlacedPoint extends BenchChartPointView {
  /** Centre of the mark, in viewBox units. */
  x: number;
  y: number;
}

export interface AxisTick {
  value: number;
  /** Position along the axis, in viewBox units. */
  at: number;
  label: string;
}

export interface ChartLayout {
  width: number;
  height: number;
  /** The drawing area inside the axes. */
  plot: { x: number; y: number; width: number; height: number };
  /** Cost, left to right. */
  xTicks: AxisTick[];
  /** Pass rate, bottom to top. */
  yTicks: AxisTick[];
  points: PlacedPoint[];
  /** The highest cost the x axis reaches. */
  costMax: number;
}

export interface ChartOptions {
  width?: number;
  height?: number;
}

const PAD = { top: 16, right: 24, bottom: 44, left: 64 };
/** Ticks on each axis, besides the one at zero. */
const INTERVALS = 4;

/** A round number at or above `value`: 1, 2 or 5 times a power of ten. */
export function niceCeiling(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) {
    const candidate = step * power;
    // Floating-point sums (a cost is a sum of costs) land just above a round number by 1e-17.
    if (candidate >= value - value * 1e-9) return candidate;
  }
  return 10 * power;
}

/** A cost on the axis: enough decimals to tell two ticks apart, never a currency symbol. */
function costTick(value: number, max: number): string {
  const digits = max < 0.1 ? 4 : max < 10 ? 2 : 0;
  return `$${value.toFixed(digits)}`;
}

/**
 * Places every point in a viewBox of `width` by `height`. The order of the points is kept, so the
 * drawing follows the same order as the text table beside it.
 */
export function chartLayout(
  points: readonly BenchChartPointView[],
  options: ChartOptions = {},
): ChartLayout {
  const width = options.width ?? 560;
  const height = options.height ?? 300;
  const plot = {
    x: PAD.left,
    y: PAD.top,
    width: Math.max(1, width - PAD.left - PAD.right),
    height: Math.max(1, height - PAD.top - PAD.bottom),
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
  const placed = points.map((point): PlacedPoint => {
    const share = Math.min(1, Math.max(0, point.costUsd / costMax));
    const rate = Math.min(1, Math.max(0, point.passRate));
    return {
      ...point,
      x: plot.x + plot.width * share,
      y: plot.y + plot.height * (1 - rate),
    };
  });
  return { width, height, plot, xTicks, yTicks, points: placed, costMax };
}
