/**
 * The geometry of the Numbers view's charts: pure functions from the values the server sent to
 * coordinates in a fixed viewBox. No DOM, no measurement, no clock, so the same numbers always
 * draw the same way and the layout is tested on its own. `niceCeiling` is ported from the current
 * page's `src/ui/web/chart-layout.ts`.
 *
 * A value the log did not report is not a bar of length zero: it is left out of the drawing and
 * returned in `missing`, so the chart can list it under itself in words.
 */

/** One named count: a stage, a check, a class of refused request. */
export interface BarDatum {
  readonly key: string;
  readonly label: string;
  readonly value: number | null;
}

/** One row of parts side by side: the completed, failed and cancelled tasks of one group. */
export interface StackDatum {
  readonly key: string;
  readonly label: string;
  readonly parts: readonly (number | null)[];
  /** The row's value as the server sent it; the sum of the parts when it sent none. */
  readonly total?: number;
}

interface AxisTick {
  readonly value: number;
  /** Position along the axis, in viewBox units. */
  readonly at: number;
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

export interface ChartGeometry {
  readonly width: number;
  readonly height: number;
  readonly plot: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly barHeight: number;
  readonly ticks: readonly AxisTick[];
  readonly rows: readonly PlacedRow[];
  /** The keys of the rows that hold a value the log did not report: not drawn. */
  readonly missing: readonly string[];
  /** The count the axis reaches. */
  readonly max: number;
}

const CHART_WIDTH = 640;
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
  for (const step of [1, 2, 5, 10]) {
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

/**
 * Lays out rows of parts placed end to end, one row under the other. A row with one part is a
 * plain bar. The order of the rows is kept, so the drawing follows the table beside it.
 */
export function stackLayout(
  data: readonly StackDatum[],
  width = CHART_WIDTH,
): ChartGeometry {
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
  const rows = drawn.map(({ datum, parts }, index): PlacedRow => {
    let x = plot.x;
    const segments = parts.map((value, series): Segment => {
      const segment = { series, value, x, width: scale(value) };
      x += segment.width;
      return segment;
    });
    return {
      key: datum.key,
      label: datum.label,
      shortLabel: shortLabel(datum.label),
      y: plot.y + index * ROW_HEIGHT + (ROW_HEIGHT - BAR_HEIGHT) / 2,
      segments,
      total: datum.total ?? sum(parts),
      valueX: x + 6,
    };
  });
  const intervals = tickIntervals(max);
  const ticks = Array.from(
    { length: intervals + 1 },
    (_, i): AxisTick => ({
      value: (max * i) / intervals,
      at: plot.x + (plot.width * i) / intervals,
    }),
  );
  return {
    width,
    height: plot.y + plot.height + AXIS_ROOM,
    plot,
    barHeight: BAR_HEIGHT,
    ticks,
    rows,
    missing,
    max,
  };
}

/** Lays out one bar per named count. */
export function barLayout(
  data: readonly BarDatum[],
  width = CHART_WIDTH,
): ChartGeometry {
  return stackLayout(
    data.map((datum) => ({
      key: datum.key,
      label: datum.label,
      parts: [datum.value],
    })),
    width,
  );
}
