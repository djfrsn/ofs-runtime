/**
 * The geometry of the kit's charts: pure functions from values to coordinates in a fixed viewBox.
 * No DOM, no measurement, no clock, so the same values always draw the same way and the layout is
 * tested on its own. Ported from the Numbers view (bars, stacks) and the Measure view (points),
 * which ported `niceCeiling` from the current page's `src/ui/web/chart-layout.ts`.
 *
 * A value that was not reported is never a bar of length zero or a point at zero: it is left out
 * of the drawing and returned in `missing`, so the chart can list it under itself in words.
 */

/** One named count: a stage, a check, a class of refused request. */
export interface BarDatum {
  readonly key: string;
  readonly label: string;
  readonly value: number | null;
}

/** One row of parts end to end: the completed, failed and cancelled tasks of one group. */
export interface StackDatum {
  readonly key: string;
  readonly label: string;
  readonly parts: readonly (number | null)[];
  /** The row's value as the source sent it; the sum of the parts when it sent none. */
  readonly total?: number;
}

/** One point: a configuration's cost against its pass rate, say. */
export interface PointDatum {
  readonly key: string;
  readonly label: string;
  readonly x: number | null;
  readonly y: number | null;
  /** Which series the point is in: its mark's outline says so, not only its colour. */
  readonly series?: number;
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

interface Segment {
  /** The index of the part, and so of its series. */
  readonly series: number;
  readonly value: number;
  readonly x: number;
  readonly width: number;
}

export interface PlacedRow {
  readonly key: string;
  readonly label: string;
  /** The label cut to fit the label column; the whole of it goes in the row's title. */
  readonly shortLabel: string;
  /** The top of the row's bar. */
  readonly y: number;
  readonly segments: readonly Segment[];
  readonly total: number;
  /** Where the row's value is written, just after the end of its bar. */
  readonly valueX: number;
}

export interface BarGeometry {
  readonly width: number;
  readonly height: number;
  readonly plot: PlotArea;
  readonly barHeight: number;
  readonly ticks: readonly AxisTick[];
  readonly rows: readonly PlacedRow[];
  /** The keys of the rows that hold a value that was not reported: not drawn. */
  readonly missing: readonly string[];
  /** The count the axis reaches. */
  readonly max: number;
}

export interface PlacedPoint {
  readonly key: string;
  readonly label: string;
  readonly series: number;
  readonly value: { readonly x: number; readonly y: number };
  /** Centre of the mark, in viewBox units. */
  readonly x: number;
  readonly y: number;
}

export interface PointGeometry {
  readonly width: number;
  readonly height: number;
  readonly plot: PlotArea;
  /** Left to right. */
  readonly xTicks: readonly AxisTick[];
  /** Bottom to top. */
  readonly yTicks: readonly AxisTick[];
  readonly points: readonly PlacedPoint[];
  /** The keys of the points with a value that was not reported: not drawn. */
  readonly missing: readonly string[];
  readonly xMax: number;
  readonly yMax: number;
}

const BAR_CHART_WIDTH = 640;
const LABEL_WIDTH = 168;
/** Room after the longest bar for its value. */
const VALUE_ROOM = 56;
const ROW_HEIGHT = 26;
const BAR_HEIGHT = 14;
const TOP = 8;
/** Room under the bars for the axis and its tick labels. */
const AXIS_ROOM = 26;
/** Characters of a label that fit the label column. */
const LABEL_CHARS = 20;

/** A round number at or above `value`: 1, 2 or 5 times a power of ten. */
export function niceCeiling(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5]) {
    const candidate = step * power;
    // Floating-point sums land just above a round number by 1e-17.
    if (candidate >= value - value * 1e-9) return candidate;
  }
  return 10 * power;
}

/** How many steps the count axis has: whole numbers at every tick, five at most. */
export function tickIntervals(max: number): number {
  for (const intervals of [5, 4]) {
    if (Number.isInteger(max / intervals)) return intervals;
  }
  return Math.max(1, Math.min(5, Math.round(max)));
}

/** A label cut to `chars` characters, with an ellipsis when it was cut. */
export function shortLabel(label: string, chars = LABEL_CHARS): string {
  return label.length > chars ? `${label.slice(0, chars - 1)}…` : label;
}

function sum(parts: readonly number[]): number {
  return parts.reduce((total, part) => total + part, 0);
}

function known(parts: readonly (number | null)[]): number[] | null {
  const values: number[] = [];
  for (const part of parts) {
    if (part === null) return null;
    values.push(part);
  }
  return values;
}

function placeRow(
  datum: StackDatum,
  parts: readonly number[],
  index: number,
  scale: (value: number) => number,
): PlacedRow {
  let x = LABEL_WIDTH;
  const segments = parts.map((value, series): Segment => {
    const segment = { series, value, x, width: scale(value) };
    x += segment.width;
    return segment;
  });
  return {
    key: datum.key,
    label: datum.label,
    shortLabel: shortLabel(datum.label),
    y: TOP + index * ROW_HEIGHT + (ROW_HEIGHT - BAR_HEIGHT) / 2,
    segments,
    total: datum.total ?? sum(parts),
    valueX: x + 6,
  };
}

/**
 * Lays out rows of parts placed end to end, one row under the other. A row with one part is a
 * plain bar. The order of the rows is kept, so the drawing follows the table beside it. A row with
 * any part not reported is not drawn at all: a stack with a hole would read as a smaller total.
 */
export function stackLayout(
  data: readonly StackDatum[],
  width = BAR_CHART_WIDTH,
): BarGeometry {
  const drawn = data.flatMap((datum) => {
    const parts = known(datum.parts);
    return parts === null ? [] : [{ datum, parts }];
  });
  const missing = data
    .filter((datum) => known(datum.parts) === null)
    .map((datum) => datum.key);
  const max = niceCeiling(Math.max(0, ...drawn.map(({ parts }) => sum(parts))));
  const plot = {
    x: LABEL_WIDTH,
    y: TOP,
    width: Math.max(1, width - LABEL_WIDTH - VALUE_ROOM),
    height: Math.max(1, drawn.length) * ROW_HEIGHT,
  };
  const scale = (value: number) => (plot.width * value) / max;
  const rows = drawn.map(({ datum, parts }, index) =>
    placeRow(datum, parts, index, scale),
  );
  const intervals = tickIntervals(max);
  const axis = Array.from({ length: intervals + 1 }, (_, i): AxisTick => {
    const value = (max * i) / intervals;
    return {
      value,
      at: plot.x + (plot.width * i) / intervals,
      label: String(value),
    };
  });
  return {
    width,
    height: plot.y + plot.height + AXIS_ROOM,
    plot,
    barHeight: BAR_HEIGHT,
    ticks: axis,
    rows,
    missing,
    max,
  };
}

/** Lays out one bar per named count. */
export function barLayout(
  data: readonly BarDatum[],
  width = BAR_CHART_WIDTH,
): BarGeometry {
  return stackLayout(
    data.map((datum) => ({
      key: datum.key,
      label: datum.label,
      parts: [datum.value],
    })),
    width,
  );
}

/** How a point chart is drawn: its size, how its ticks read, and a fixed range where one is known. */
export interface PointAxes {
  readonly xTick: (value: number, max: number) => string;
  readonly yTick: (value: number, max: number) => string;
  /** The top of the y axis when its range is known (1 for a share): never stretched to the data. */
  readonly yMax?: number;
  readonly width?: number;
  readonly height?: number;
}

const POINT_PAD = { top: 16, right: 24, bottom: 44, left: 64 };
/** Ticks on each axis, besides the one at zero. */
const POINT_INTERVALS = 4;

function clamp(value: number, max: number): number {
  return Math.min(1, Math.max(0, value / max));
}

function ticks(
  max: number,
  label: (value: number, max: number) => string,
  at: (share: number) => number,
): AxisTick[] {
  return Array.from({ length: POINT_INTERVALS + 1 }, (_, i) => {
    const share = i / POINT_INTERVALS;
    return {
      value: max * share,
      at: at(share),
      label: label(max * share, max),
    };
  });
}

/**
 * Places every point with both values reported, x from 0 to a round number at or above the
 * largest x, y from 0 to `yMax` (or a round number above the largest y). The order of the points
 * is kept, so the drawing follows the table beside it.
 */
export function pointLayout(
  data: readonly PointDatum[],
  axes: PointAxes,
): PointGeometry {
  const width = axes.width ?? 560;
  const height = axes.height ?? 300;
  const plot: PlotArea = {
    x: POINT_PAD.left,
    y: POINT_PAD.top,
    width: width - POINT_PAD.left - POINT_PAD.right,
    height: height - POINT_PAD.top - POINT_PAD.bottom,
  };
  const drawn = data.flatMap((datum) =>
    datum.x === null || datum.y === null
      ? []
      : [{ datum, x: datum.x, y: datum.y }],
  );
  const missing = data
    .filter((datum) => datum.x === null || datum.y === null)
    .map((datum) => datum.key);
  const xMax = niceCeiling(Math.max(0, ...drawn.map((p) => p.x)));
  const yMax = axes.yMax ?? niceCeiling(Math.max(0, ...drawn.map((p) => p.y)));
  const points = drawn.map(
    ({ datum, x, y }): PlacedPoint => ({
      key: datum.key,
      label: datum.label,
      series: datum.series ?? 0,
      value: { x, y },
      x: plot.x + plot.width * clamp(x, xMax),
      y: plot.y + plot.height * (1 - clamp(y, yMax)),
    }),
  );
  return {
    width,
    height,
    plot,
    xTicks: ticks(xMax, axes.xTick, (s) => plot.x + plot.width * s),
    yTicks: ticks(yMax, axes.yTick, (s) => plot.y + plot.height * (1 - s)),
    points,
    missing,
    xMax,
    yMax,
  };
}
