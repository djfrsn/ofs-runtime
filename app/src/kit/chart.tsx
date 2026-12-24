import { useId, useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  type ChartData,
  columnsOf,
  type Plot,
  plotOf,
  rowsOf,
  summaryOf,
} from "./chart-data.ts";
import {
  colourOf,
  fillOf,
  Legend,
  MOST_SERIES,
  Patterns,
} from "./chart-marks.tsx";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { numberText } from "./format.ts";
import { Table } from "./table.tsx";
import { tokenPx } from "./token.ts";
import "./chart.css";

/** Recharts is given numbers; these are the tokens'. */
const readSizes = () => ({
  bar: tokenPx("size-chart-bar"),
  dot: tokenPx("size-chart-dot"),
  /** Between the bars of a distribution, which otherwise touch. */
  seam: tokenPx("size-chart-line"),
  gap: tokenPx("space-2"),
});

/** With more points than this a dot on each hides the line. */
const MOST_DOTS = 31;
const ROWS_A_PAGE = 10;
const LONGEST_TICK = 14;

const cut = (label: string) =>
  label.length > LONGEST_TICK ? `${label.slice(0, LONGEST_TICK)}…` : label;

/** The values of the category under the pointer, or the one the arrow keys have reached. */
function Values(props: {
  readonly plot: Plot;
  readonly unit: string | undefined;
  /** These two are given by Recharts. */
  readonly active?: boolean;
  readonly activeIndex?: string | null;
}) {
  const { plot, unit, active = false, activeIndex = null } = props;
  const point =
    active && activeIndex !== null
      ? plot.points[Number(activeIndex)]
      : undefined;
  if (point === undefined) return null;
  return (
    <div className="ofs-chart-values">
      <strong>{point.category}</strong>
      {plot.labels.map((label, series) => {
        const value = point.values[series] ?? null;
        return (
          <span key={label}>
            {label}: {value === null ? "not recorded" : numberText(value, unit)}
          </span>
        );
      })}
    </div>
  );
}

function Drawing(props: {
  readonly chart: string;
  readonly kind: ChartData["kind"];
  readonly plot: Plot;
  readonly name: string;
  readonly unit: string | undefined;
  readonly firstShown: number | undefined;
}) {
  const { chart, kind, plot, name, unit, firstShown } = props;
  const [sizes] = useState(readSizes);
  const drawn = plot.labels.slice(0, MOST_SERIES);
  const margin = {
    top: sizes.gap,
    right: sizes.gap,
    bottom: 0,
    left: 0,
  };
  return (
    <ComposedChart
      responsive
      className="ofs-chart-drawing"
      data={plot.points}
      margin={margin}
      {...(kind === "distribution" && { barCategoryGap: sizes.seam })}
      role="img"
      aria-label={name}
    >
      <CartesianGrid vertical={false} />
      <XAxis dataKey="category" tickFormatter={cut} tickLine={false} />
      <YAxis width="auto" tickLine={false} axisLine={false} />
      <Tooltip
        isAnimationActive={false}
        content={<Values plot={plot} unit={unit} />}
        {...(firstShown !== undefined && { defaultIndex: firstShown })}
      />
      {drawn.map((label, index) =>
        kind === "line" ? (
          <Line
            key={label}
            className="ofs-chart-line"
            data-series={index + 1}
            dataKey={`values[${index}]`}
            name={label}
            stroke={colourOf(index)}
            dot={plot.points.length <= MOST_DOTS && { r: sizes.dot }}
            connectNulls={false}
            isAnimationActive={false}
          />
        ) : (
          <Bar
            key={label}
            dataKey={`values[${index}]`}
            name={label}
            fill={fillOf(chart, index)}
            stroke={colourOf(index)}
            {...(kind === "stacked" && { stackId: "all" })}
            {...(kind !== "distribution" && { maxBarSize: sizes.bar })}
            isAnimationActive={false}
          />
        ),
      )}
    </ComposedChart>
  );
}

/**
 * Numbers as a picture, and always the same numbers as a sentence and as a table. Its height is the
 * same while it loads and when it is drawn; only opening the table adds to it.
 */
export function Chart(props: {
  readonly title: string;
  /** False where the heading of its card says it: the title is then only spoken. */
  readonly titled?: boolean;
  readonly data: ChartData;
  /** What the categories are, the heading of their column in the table: `Day`. */
  readonly axis: string;
  readonly unit?: string;
  readonly state?: DataState;
  /** Why there may be nothing to draw. */
  readonly empty?: string;
  /** The place of the category whose values are shown before a reader points at one. */
  readonly firstShown?: number;
  /** The table is open from the start. */
  readonly firstOpen?: boolean;
}) {
  const { title, data, axis, unit, state = READY } = props;
  const chart = useId();
  const plot = plotOf(data);
  const summary = summaryOf(plot, unit);
  const ready = state.kind === "ready" && plot.points.length > 0;
  return (
    <figure className="ofs-chart" aria-busy={state.kind === "loading"}>
      <figcaption className={props.titled === false ? "kit-spoken" : undefined}>
        {title}
      </figcaption>
      <Patterns
        chart={chart}
        count={Math.min(plot.labels.length, MOST_SERIES)}
      />
      <div className="ofs-chart-body">
        {ready && (
          <p className="ofs-chart-summary" title={summary}>
            {summary}
          </p>
        )}
        <div className="ofs-chart-plot">
          {ready ? (
            <Drawing
              chart={chart}
              kind={data.kind}
              plot={plot}
              name={`${title}. ${summary}`}
              unit={unit}
              firstShown={props.firstShown}
            />
          ) : (
            <InPlace state={state} empty={props.empty ?? "Nothing recorded"} />
          )}
        </div>
        {plot.labels.length > 1 && (
          <Legend
            chart={chart}
            labels={plot.labels}
            line={data.kind === "line"}
            table={ready}
          />
        )}
      </div>
      <div className="ofs-chart-numbers">
        {ready && (
          <details open={props.firstOpen}>
            <summary>The numbers as a table</summary>
            <Table
              label={`${title}: the numbers`}
              columns={columnsOf(plot, axis)}
              rows={rowsOf(plot, unit)}
              {...(plot.points.length > ROWS_A_PAGE && {
                pageSize: ROWS_A_PAGE,
              })}
            />
          </details>
        )}
      </div>
    </figure>
  );
}
