/**
 * The stacked chart of a split: what finished in each group, by how it finished. It is drawn from
 * the kit's layout (`stackLayout`), legend and list of what was not drawn, on the kit's chart
 * slots and tokens; only the drawing stays here, because each part of a bar says its count with
 * its unit ("3 tasks completed") and the kit's `StackChart` titles a part without one
 * ("3 completed"). Every other chart of the view is the kit's `BarChart`.
 *
 * A chart is a picture of the table that follows it: the drawing says so in its name. Series
 * differ by fill (solid, hatched, outline) as well as by colour, and a value not reported is
 * never drawn: it is listed under the chart.
 */
import { useId } from "react";
import { plural } from "../../format.ts";
import {
  type BarGeometry,
  type PlacedRow,
  type StackDatum,
  stackLayout,
} from "../../kit/chart-layout.ts";
import { Legend, Missing } from "../../kit/chart-parts.tsx";
import type { ChartSeries } from "../../kit/charts.tsx";

/** An id usable in `url(#…)`: React's own ids hold characters a fragment should not. */
function fragmentId(raw: string): string {
  return `numbers-hatch-${raw.replaceAll(/[^a-zA-Z0-9_-]/g, "")}`;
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

function Axis(props: { readonly chart: BarGeometry }) {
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

/** The name of the series at `index`; the parts of a row and the series are in the same order. */
function nameOf(series: readonly ChartSeries[], index: number): string {
  return series
    .slice(index, index + 1)
    .map((one) => one.name)
    .join("");
}

function Row(props: {
  readonly row: PlacedRow;
  readonly chart: BarGeometry;
  readonly hatch: string;
  readonly series: readonly ChartSeries[];
}) {
  const { row, chart, hatch, series } = props;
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
          fill={segment.series % 3 === 1 ? `url(#${hatch})` : undefined}
        >
          <title>{`${row.label}: ${plural(segment.value, "task")} ${nameOf(series, segment.series)}`}</title>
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

/** Rows of parts end to end: what finished in each group, by how it finished. */
export function StackChart(props: {
  readonly title: string;
  readonly series: readonly ChartSeries[];
  readonly data: readonly StackDatum[];
}) {
  const hatch = fragmentId(useId());
  const chart = stackLayout(props.data);
  const missing = props.data
    .filter((datum) => chart.missing.includes(datum.key))
    .map((datum) => datum.label);
  return (
    <figure data-slot="chart-figure" className="m-0 mb-sm w-full min-w-0">
      <Legend series={props.series} hatch={hatch} />
      <svg
        role="img"
        aria-label={`${props.title}: a chart of the table that follows it`}
        viewBox={`0 0 ${chart.width} ${chart.height}`}
        data-slot="chart"
        className="block h-auto w-full max-w-160"
      >
        <Hatch id={hatch} />
        <Axis chart={chart} />
        {chart.rows.map((row) => (
          <Row
            key={row.key}
            row={row}
            chart={chart}
            hatch={hatch}
            series={props.series}
          />
        ))}
      </svg>
      <Missing labels={missing} />
    </figure>
  );
}
