/**
 * Charts, drawn by React as SVG from the geometry of `chart-layout.ts` (no library). A chart is a
 * picture of a table that stands with it: the table is what the keyboard and a screen reader use,
 * so the drawing says so in its name and points to it. Every bar carries its value in words beside
 * it; every point carries its name. Series differ by more than colour: a bar's fill (solid,
 * hatched, outline) or a point's outline (disc, square, diamond), and a legend says each in words.
 * A value that was not reported is never drawn; it is listed under the chart.
 *
 * Slots: `chart-figure`, `chart`, `chart-axes`, `chart-grid`, `chart-axis`, `chart-tick`,
 * `chart-row` (`data-row`), `chart-label`, `chart-bar` (`data-series`), `chart-value`,
 * `chart-points`, `chart-point` (`data-point`, `data-series`), `chart-point-label`,
 * `chart-legend`, `chart-swatch`, `chart-missing`, `chart-hatch-ground`, `chart-hatch-line`.
 */
import { type ReactNode, useId } from "react";
import type { DataAttributes } from "./attributes.ts";
import {
  type BarDatum,
  type BarGeometry,
  type PlacedRow,
  type PointAxes,
  type PointDatum,
  type StackDatum,
  barLayout,
  pointLayout,
  stackLayout,
} from "./chart-layout.ts";
import {
  ChartPoint,
  Legend,
  Missing,
  PointAxesDrawing,
} from "./chart-parts.tsx";

/** A series of a chart: its name, said in the legend and in each mark's title. */
export interface ChartSeries {
  readonly name: string;
}

/** What the chart's name adds to its title, when the table is not the one that follows it. */
const TABLE_NOTE = "a chart of the table that follows it";

/** An id usable in `url(#…)`: React's own ids hold characters a fragment should not. */
function fragmentId(raw: string): string {
  return `chart-hatch-${raw.replaceAll(/[^a-zA-Z0-9_-]/g, "")}`;
}

function Hatch(props: { readonly id: string }) {
  return (
    <defs>
      <pattern
        id={props.id}
        patternUnits="userSpaceOnUse"
        width="6"
        height="6"
        patternTransform="rotate(45)"
      >
        <rect width="6" height="6" data-slot="chart-hatch-ground" />
        <line x1="0" y1="0" x2="0" y2="6" data-slot="chart-hatch-line" />
      </pattern>
    </defs>
  );
}

function BarAxis(props: { readonly chart: BarGeometry }) {
  const { chart } = props;
  const bottom = chart.plot.y + chart.plot.height;
  return (
    <g aria-hidden="true" data-slot="chart-axes">
      {chart.ticks.map((tick) => (
        <g key={tick.value}>
          <line
            x1={tick.at}
            x2={tick.at}
            y1={chart.plot.y}
            y2={bottom}
            data-slot="chart-grid"
          />
          <text
            x={tick.at}
            y={bottom + 16}
            textAnchor="middle"
            data-slot="chart-tick"
          >
            {tick.label}
          </text>
        </g>
      ))}
      <line
        x1={chart.plot.x}
        x2={chart.plot.x}
        y1={chart.plot.y}
        y2={bottom}
        data-slot="chart-axis"
      />
    </g>
  );
}

function Svg(props: {
  readonly width: number;
  readonly height: number;
  readonly title: string;
  readonly tableNote: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <svg
      role="img"
      aria-label={`${props.title}: ${props.tableNote ?? TABLE_NOTE}`}
      viewBox={`0 0 ${props.width} ${props.height}`}
      data-slot="chart"
      className="block h-auto w-full max-w-160"
    >
      {props.children}
    </svg>
  );
}

function BarRow(props: {
  readonly row: PlacedRow;
  readonly chart: BarGeometry;
  readonly hatch: string;
  readonly titleOf: (row: PlacedRow, series: number, value: number) => string;
}) {
  const { row, chart } = props;
  const middle = row.y + chart.barHeight / 2;
  return (
    <g data-slot="chart-row" data-row={row.key}>
      <text
        x={chart.plot.x - 8}
        y={middle}
        dominantBaseline="central"
        textAnchor="end"
        data-slot="chart-label"
      >
        <title>{row.label}</title>
        {row.shortLabel}
      </text>
      {row.segments.map((segment) => (
        <rect
          key={segment.series}
          x={segment.x}
          y={row.y}
          width={segment.width}
          height={chart.barHeight}
          data-slot="chart-bar"
          data-series={String(segment.series % 3)}
          fill={segment.series % 3 === 1 ? `url(#${props.hatch})` : undefined}
        >
          <title>{props.titleOf(row, segment.series, segment.value)}</title>
        </rect>
      ))}
      <text
        x={row.valueX}
        y={middle}
        dominantBaseline="central"
        data-slot="chart-value"
      >
        {String(row.total)}
      </text>
    </g>
  );
}

type FigureProps = DataAttributes & {
  /** What the chart shows; its accessible name, with `tableNote`. */
  readonly title: string;
  /** Where the table of the same values is ("a chart of the table that follows it"). */
  readonly tableNote?: string;
};

function BarFigure(
  props: FigureProps & {
    readonly chart: BarGeometry;
    readonly labels: ReadonlyMap<string, string>;
    readonly series: readonly ChartSeries[];
    readonly titleOf: (row: PlacedRow, series: number, value: number) => string;
  },
) {
  const { chart, labels, series, titleOf, title, tableNote, ...data } = props;
  const hatch = fragmentId(useId());
  return (
    <figure
      {...data}
      data-slot="chart-figure"
      className="m-0 mb-sm w-full min-w-0"
    >
      {series.length > 1 ? <Legend series={series} hatch={hatch} /> : null}
      <Svg
        width={chart.width}
        height={chart.height}
        title={title}
        tableNote={tableNote}
      >
        <Hatch id={hatch} />
        <BarAxis chart={chart} />
        {chart.rows.map((row) => (
          <BarRow
            key={row.key}
            row={row}
            chart={chart}
            hatch={hatch}
            titleOf={titleOf}
          />
        ))}
      </Svg>
      <Missing labels={chart.missing.map((key) => labels.get(key) ?? key)} />
    </figure>
  );
}

function labelsOf(
  data: readonly { readonly key: string; readonly label: string }[],
) {
  return new Map(data.map((d) => [d.key, d.label]));
}

/** One bar per named count. */
export function BarChart(
  props: FigureProps & { readonly data: readonly BarDatum[] },
) {
  const { data, ...figure } = props;
  return (
    <BarFigure
      {...figure}
      chart={barLayout(data)}
      labels={labelsOf(data)}
      series={[]}
      titleOf={(row, _series, value) => `${row.label}: ${value}`}
    />
  );
}

/** Rows of parts end to end: what finished in each group, by how it finished. */
export function StackChart(
  props: FigureProps & {
    readonly series: readonly ChartSeries[];
    readonly data: readonly StackDatum[];
  },
) {
  const { data, series, ...figure } = props;
  return (
    <BarFigure
      {...figure}
      chart={stackLayout(data)}
      labels={labelsOf(data)}
      series={series}
      titleOf={(row, index, value) =>
        `${row.label}: ${value} ${series[index]?.name ?? ""}`.trim()
      }
    />
  );
}

/** One point per thing against two values: a configuration's cost against its pass rate. */
export function PointChart(
  props: FigureProps & {
    readonly data: readonly PointDatum[];
    readonly axes: PointAxes;
    /** What each axis measures, in words under and above it. */
    readonly xName: string;
    readonly yName: string;
    /** Named when the points are of more than one kind; their outlines differ. */
    readonly series?: readonly ChartSeries[];
  },
) {
  const { data, axes, xName, yName, series, title, tableNote, ...rest } = props;
  const chart = pointLayout(data, axes);
  const labels = labelsOf(data);
  const kinds = series ?? [];
  return (
    <figure
      {...rest}
      data-slot="chart-figure"
      className="m-0 mb-sm w-full min-w-0"
    >
      {kinds.length > 1 ? <Legend series={kinds} hatch="" points /> : null}
      <Svg
        width={chart.width}
        height={chart.height}
        title={title}
        tableNote={tableNote}
      >
        <PointAxesDrawing chart={chart} xName={xName} yName={yName} />
        <g data-slot="chart-points">
          {chart.points.map((point) => (
            <ChartPoint key={point.key} point={point} />
          ))}
        </g>
      </Svg>
      <Missing labels={chart.missing.map((key) => labels.get(key) ?? key)} />
    </figure>
  );
}
