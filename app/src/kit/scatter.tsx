/**
 * Things by two numbers of each: where one stands against the others. As a `Chart`, it always has a
 * sentence and a table with the same numbers. Five are drawn, each in a colour and a shape of its
 * own; the table has all of them.
 */
import { useState } from "react";
import { colourOf, MOST_SERIES } from "./chart-marks.tsx";
import { type DataState, InPlace, READY } from "./data-state.tsx";
import { numberText } from "./format.ts";
import type { Column, TableRow } from "./table-order.ts";
import { Table } from "./table.tsx";
import "./chart.css";
import "./scatter.css";

export interface ScatterPoint {
  readonly label: string;
  readonly x: number;
  readonly y: number;
}

/** One of the two numbers: what it is, and its unit. */
export interface ScatterAxis {
  readonly label: string;
  readonly unit?: string;
  /** Where the axis ends when no point is beyond it: 100 for a share in percent. */
  readonly most?: number;
}

const ROWS_A_PAGE = 10;

/** The next of 1, 2 and 5 times a power of ten: where an axis ends. */
export function endOf(most: number): number {
  if (!(most > 0)) return 1;
  const power = 10 ** Math.floor(Math.log10(most));
  const step = [1, 2, 5, 10].find((times) => times * power >= most) ?? 10;
  // A product of two floats has digits that a sum of them has not.
  return Number((step * power).toPrecision(12));
}

const endOfAxis = (axis: ScatterAxis, values: readonly number[]) =>
  Math.max(axis.most ?? 0, endOf(Math.max(0, ...values)));

/** How far along its axis a value is, in percent. */
const along = (value: number, end: number) =>
  `${Math.min(100, Math.max(0, (value / end) * 100))}%`;

const wordsOf = (point: ScatterPoint, x: ScatterAxis, y: ScatterAxis) =>
  `${point.label}: ${y.label.toLowerCase()} ${numberText(point.y, y.unit)}, ${x.label.toLowerCase()} ${numberText(point.x, x.unit)}`;

const columnsOf = (
  named: string,
  x: ScatterAxis,
  y: ScatterAxis,
): readonly Column[] => [
  { id: "label", label: named, type: "text" },
  { id: "y", label: y.label, type: "number" },
  { id: "x", label: x.label, type: "number" },
];

const numberCell = (value: number, unit?: string) =>
  unit === undefined
    ? ({ type: "number", value } as const)
    : ({ type: "number", value, unit } as const);

const rowsOf = (
  points: readonly ScatterPoint[],
  x: ScatterAxis,
  y: ScatterAxis,
): readonly TableRow[] =>
  points.map((point) => ({
    id: point.label,
    cells: {
      label: { type: "text", text: point.label },
      y: numberCell(point.y, y.unit),
      x: numberCell(point.x, x.unit),
    },
  }));

/** The lines across, at each quarter of the height. */
const LINES = ["0%", "25%", "50%", "75%", "100%"];

/** The mark of the series at `index`: its shape is drawn by the stylesheet, around the point. */
const Mark = (props: { readonly index: number }) => (
  <g
    className="ofs-scatter-mark"
    data-series={props.index + 1}
    fill={colourOf(props.index)}
    stroke={colourOf(props.index)}
  >
    {props.index % 3 === 0 ? <circle /> : <rect />}
  </g>
);

function Drawing(props: {
  readonly name: string;
  readonly points: readonly ScatterPoint[];
  readonly x: ScatterAxis;
  readonly y: ScatterAxis;
}) {
  const { name, points, x, y } = props;
  const [at, setAt] = useState<number | null>(null);
  const drawn = points.slice(0, MOST_SERIES);
  const xEnd = endOfAxis(
    x,
    drawn.map((point) => point.x),
  );
  const yEnd = endOfAxis(
    y,
    drawn.map((point) => point.y),
  );
  const shown = at === null ? undefined : drawn[at];
  return (
    <div className="ofs-scatter">
      <span className="ofs-scatter-up">{y.label}</span>
      <div className="ofs-scatter-ticks" data-axis="y" aria-hidden="true">
        <span>{numberText(yEnd, y.unit)}</span>
        <span>{numberText(0, y.unit)}</span>
      </div>
      <div className="ofs-scatter-field">
        <svg className="ofs-scatter-drawing" role="group" aria-label={name}>
          {LINES.map((line) => (
            <line
              key={line}
              className="ofs-scatter-line"
              x1="0"
              x2="100%"
              y1={line}
              y2={line}
            />
          ))}
          {drawn.map((point, index) => (
            <svg
              key={point.label}
              className="ofs-scatter-point"
              x={along(point.x, xEnd)}
              y={along(yEnd - point.y, yEnd)}
              role="img"
              aria-label={wordsOf(point, x, y)}
              tabIndex={0}
              onPointerEnter={() => setAt(index)}
              onPointerLeave={() => setAt(null)}
              onFocus={() => setAt(index)}
              onBlur={() => setAt(null)}
            >
              <Mark index={index} />
            </svg>
          ))}
        </svg>
        {shown !== undefined && (
          <div className="ofs-chart-values ofs-scatter-values">
            <strong>{shown.label}</strong>
            <span>
              {y.label}: {numberText(shown.y, y.unit)}
            </span>
            <span>
              {x.label}: {numberText(shown.x, x.unit)}
            </span>
          </div>
        )}
      </div>
      <div className="ofs-scatter-ticks" data-axis="x" aria-hidden="true">
        <span>{numberText(0, x.unit)}</span>
        <span>{x.label}</span>
        <span>{numberText(xEnd, x.unit)}</span>
      </div>
    </div>
  );
}

/** Names each thing that is drawn beside its mark, and sends a reader to the table for the others. */
function Legend(props: { readonly labels: readonly string[] }) {
  const { labels } = props;
  const undrawn = labels.length - MOST_SERIES;
  return (
    <ul className="ofs-chart-legend">
      {labels.slice(0, MOST_SERIES).map((label, index) => (
        <li key={label}>
          <svg className="ofs-scatter-swatch" aria-hidden="true">
            <svg x="50%" y="50%" className="ofs-scatter-point">
              <Mark index={index} />
            </svg>
          </svg>
          <span className="ofs-chart-label" title={label}>
            {label}
          </span>
        </li>
      ))}
      {undrawn > 0 && <li>{undrawn} more, not drawn: see the table</li>}
    </ul>
  );
}

export function Scatter(props: {
  readonly title: string;
  /** What the things are, the heading of their column in the table: `Configuration`. */
  readonly named: string;
  /** Across, and up. */
  readonly x: ScatterAxis;
  readonly y: ScatterAxis;
  readonly points: readonly ScatterPoint[];
  readonly state?: DataState;
  /** Why there may be nothing to draw. */
  readonly empty?: string;
  /** The table is open from the start. */
  readonly firstOpen?: boolean;
}) {
  const { title, named, x, y, points, state = READY } = props;
  const summary = points.map((point) => `${wordsOf(point, x, y)}.`).join(" ");
  const ready = state.kind === "ready" && points.length > 0;
  return (
    <figure className="ofs-chart" aria-busy={state.kind === "loading"}>
      <figcaption>{title}</figcaption>
      <div className="ofs-chart-body">
        {ready && (
          <p className="ofs-chart-summary" title={summary}>
            {summary}
          </p>
        )}
        <div className="ofs-chart-plot">
          {ready ? (
            <Drawing name={title} points={points} x={x} y={y} />
          ) : (
            <InPlace state={state} empty={props.empty ?? "Nothing recorded"} />
          )}
        </div>
        {ready && <Legend labels={points.map(({ label }) => label)} />}
      </div>
      <div className="ofs-chart-numbers">
        {ready && (
          <details open={props.firstOpen}>
            <summary>The numbers as a table</summary>
            <Table
              label={`${title}: the numbers`}
              columns={columnsOf(named, x, y)}
              rows={rowsOf(points, x, y)}
              {...(points.length > ROWS_A_PAGE && { pageSize: ROWS_A_PAGE })}
            />
          </details>
        )}
      </div>
    </figure>
  );
}
