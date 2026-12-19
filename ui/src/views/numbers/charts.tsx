/**
 * The Numbers view's charts, drawn by React from the geometry of `chart-layout.ts`. A chart is a
 * picture of a table that follows it: the table is what the keyboard and a screen reader use, so
 * the drawing says so in its name and points to it. Every bar carries its value in words beside
 * it, and the series of a stack differ by fill (solid, hatched, outline) as well as by colour.
 * A value the log did not report is never drawn: it is listed under the chart.
 *
 * Candidate for the kit: a horizontal bar chart with a legend and a table form.
 */
import { type ReactNode, useId } from "react";
import { plural } from "../../format.ts";
import {
  type BarDatum,
  type ChartGeometry,
  type PlacedRow,
  type StackDatum,
  barLayout,
  stackLayout,
} from "./chart-layout.ts";
import { NOT_REPORTED } from "./numbers-format.ts";
import "./numbers.css";

/** A series of a stacked chart: its name, said in the legend and beside each bar. */
export interface Series {
  readonly name: string;
}

/** An id usable in `url(#…)`: React's own ids hold characters a fragment should not. */
function fragmentId(raw: string, what: string): string {
  return `numbers-${what}-${raw.replaceAll(/[^a-zA-Z0-9_-]/g, "")}`;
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
        <rect width="6" height="6" data-slot="numbers-hatch-ground" />
        <line x1="0" y1="0" x2="0" y2="6" data-slot="numbers-hatch-line" />
      </pattern>
    </defs>
  );
}

function Axis(props: { readonly chart: ChartGeometry }) {
  const { chart } = props;
  const bottom = chart.plot.y + chart.plot.height;
  return (
    <g aria-hidden="true">
      {chart.ticks.map((tick) => (
        <g key={tick.value}>
          <line
            x1={tick.at}
            x2={tick.at}
            y1={chart.plot.y}
            y2={bottom}
            data-slot="numbers-chart-grid"
          />
          <text
            x={tick.at}
            y={bottom + 16}
            textAnchor="middle"
            data-slot="numbers-chart-tick"
          >
            {String(tick.value)}
          </text>
        </g>
      ))}
      <line
        x1={chart.plot.x}
        x2={chart.plot.x}
        y1={chart.plot.y}
        y2={bottom}
        data-slot="numbers-chart-axis"
      />
    </g>
  );
}

function RowLabel(props: {
  readonly row: PlacedRow;
  readonly chart: ChartGeometry;
}) {
  const { row, chart } = props;
  return (
    <text
      x={chart.plot.x - 8}
      y={row.y + chart.barHeight / 2}
      dominantBaseline="central"
      textAnchor="end"
      data-slot="numbers-chart-label"
    >
      <title>{row.label}</title>
      {row.shortLabel}
    </text>
  );
}

function Frame(props: {
  readonly chart: ChartGeometry;
  /** What the chart shows, said where the drawing is: the table after it holds the values. */
  readonly title: string;
  readonly children: ReactNode;
}) {
  const { chart } = props;
  return (
    <svg
      role="img"
      aria-label={`${props.title}: a chart of the table that follows it`}
      viewBox={`0 0 ${chart.width} ${chart.height}`}
      data-slot="numbers-chart"
      className="block h-auto w-full max-w-160"
    >
      <Axis chart={chart} />
      {props.children}
    </svg>
  );
}

function Missing(props: {
  readonly keys: readonly string[];
  readonly labelOf: (key: string) => string;
}) {
  if (props.keys.length === 0) return null;
  return (
    <p data-slot="numbers-chart-missing" className="m-0 text-sm text-muted">
      Not drawn, {NOT_REPORTED}:{" "}
      {props.keys.map((key) => props.labelOf(key)).join(", ")}
    </p>
  );
}

/** One bar per named count. */
export function BarChart(props: {
  readonly title: string;
  readonly data: readonly BarDatum[];
}) {
  const chart = barLayout(props.data);
  const labels = new Map(props.data.map((d) => [d.key, d.label]));
  return (
    <figure data-slot="numbers-figure" className="m-0 mb-sm">
      <Frame chart={chart} title={props.title}>
        {chart.rows.map((row) => (
          <g key={row.key} data-slot="numbers-chart-row">
            <RowLabel row={row} chart={chart} />
            {row.segments.map((segment) => (
              <rect
                key={segment.series}
                x={segment.x}
                y={row.y}
                width={segment.width}
                height={chart.barHeight}
                data-slot="numbers-bar"
                data-series="single"
              />
            ))}
            <text
              x={row.valueX}
              y={row.y + chart.barHeight / 2}
              dominantBaseline="central"
              data-slot="numbers-chart-value"
            >
              {String(row.total)}
            </text>
          </g>
        ))}
      </Frame>
      <Missing keys={chart.missing} labelOf={(k) => labels.get(k) ?? k} />
    </figure>
  );
}

function Swatch(props: { readonly series: number; readonly hatch: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 10"
      data-slot="numbers-swatch"
      className="inline-block h-2.5 w-4 flex-none"
    >
      <rect
        x="0.75"
        y="0.75"
        width="14.5"
        height="8.5"
        data-slot="numbers-bar"
        data-series={String(props.series)}
        fill={props.series === 1 ? `url(#${props.hatch})` : undefined}
      />
    </svg>
  );
}

function Legend(props: {
  readonly series: readonly Series[];
  readonly hatch: string;
}) {
  return (
    <ul
      data-slot="numbers-legend"
      className="m-0 mb-xs flex list-none flex-wrap gap-x-lg gap-y-2xs p-0 text-sm text-ink-2"
    >
      {props.series.map((series, index) => (
        <li key={series.name} className="inline-flex items-center gap-2xs">
          <Swatch series={index} hatch={props.hatch} />
          {series.name}
        </li>
      ))}
    </ul>
  );
}

/** Rows of parts end to end: what finished in each group, by how it finished. */
export function StackChart(props: {
  readonly title: string;
  readonly series: readonly Series[];
  readonly data: readonly StackDatum[];
}) {
  const hatch = fragmentId(useId(), "hatch");
  const chart = stackLayout(props.data);
  const labels = new Map(props.data.map((d) => [d.key, d.label]));
  return (
    <figure data-slot="numbers-figure" className="m-0 mb-sm">
      <Legend series={props.series} hatch={hatch} />
      <Frame chart={chart} title={props.title}>
        <Hatch id={hatch} />
        {chart.rows.map((row) => (
          <g key={row.key} data-slot="numbers-chart-row">
            <RowLabel row={row} chart={chart} />
            {row.segments.map((segment) => (
              <rect
                key={segment.series}
                x={segment.x}
                y={row.y}
                width={segment.width}
                height={chart.barHeight}
                data-slot="numbers-bar"
                data-series={String(segment.series)}
                fill={segment.series === 1 ? `url(#${hatch})` : undefined}
              >
                <title>{`${row.label}: ${plural(segment.value, "task")} ${props.series[segment.series]?.name ?? ""}`}</title>
              </rect>
            ))}
            <text
              x={row.valueX}
              y={row.y + chart.barHeight / 2}
              dominantBaseline="central"
              data-slot="numbers-chart-value"
            >
              {String(row.total)}
            </text>
          </g>
        ))}
      </Frame>
      <Missing keys={chart.missing} labelOf={(k) => labels.get(k) ?? k} />
    </figure>
  );
}
