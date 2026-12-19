/**
 * Parts the kit's charts share: the legend in words with a swatch per series, the list of what was
 * not drawn, the axes of a point chart, and a point's mark, whose outline says its series.
 */
import type { PlacedPoint, PointGeometry } from "./chart-layout.ts";

/** Radius of a point, in viewBox units. */
const POINT_R = 5;

/** A point's mark: a disc (series 0), a square (1) or a diamond outline (2). */
function PointMark(props: {
  readonly series: number;
  readonly x: number;
  readonly y: number;
}) {
  const { x, y } = props;
  const kind = props.series % 3;
  const common = { "data-slot": "chart-mark", "data-series": String(kind) };
  if (kind === 1) {
    return (
      <rect
        {...common}
        x={x - POINT_R}
        y={y - POINT_R}
        width={POINT_R * 2}
        height={POINT_R * 2}
      />
    );
  }
  if (kind === 2) {
    const r = POINT_R + 1;
    return (
      <path
        {...common}
        d={`M${x} ${y - r} L${x + r} ${y} L${x} ${y + r} L${x - r} ${y} Z`}
      />
    );
  }
  return <circle {...common} cx={x} cy={y} r={POINT_R} />;
}

export function ChartPoint(props: { readonly point: PlacedPoint }) {
  const { point } = props;
  return (
    <g
      data-slot="chart-point"
      data-point={point.key}
      data-series={String(point.series % 3)}
    >
      <PointMark series={point.series} x={point.x} y={point.y} />
      <text
        x={point.x + POINT_R + 4}
        y={point.y + 4}
        textAnchor="start"
        data-slot="chart-point-label"
      >
        {point.label}
      </text>
    </g>
  );
}

export function PointAxesDrawing(props: {
  readonly chart: PointGeometry;
  readonly xName: string;
  readonly yName: string;
}) {
  const { plot, xTicks, yTicks, height } = props.chart;
  const bottom = plot.y + plot.height;
  return (
    <g data-slot="chart-axes">
      {yTicks.map((tick) => (
        <g key={tick.label}>
          <line
            x1={plot.x}
            x2={plot.x + plot.width}
            y1={tick.at}
            y2={tick.at}
            data-slot="chart-grid"
          />
          <text
            x={plot.x - 8}
            y={tick.at + 4}
            textAnchor="end"
            data-slot="chart-tick"
          >
            {tick.label}
          </text>
        </g>
      ))}
      {xTicks.map((tick) => (
        <text
          key={tick.label}
          x={tick.at}
          y={bottom + 16}
          textAnchor="middle"
          data-slot="chart-tick"
        >
          {tick.label}
        </text>
      ))}
      <path
        d={`M${plot.x} ${plot.y}V${bottom}H${plot.x + plot.width}`}
        fill="none"
        data-slot="chart-axis"
      />
      <text
        x={plot.x + plot.width / 2}
        y={height - 6}
        textAnchor="middle"
        data-slot="chart-tick"
      >
        {props.xName}
      </text>
      <text
        x={plot.x - 8}
        y={plot.y - 6}
        textAnchor="start"
        data-slot="chart-tick"
      >
        {props.yName}
      </text>
    </g>
  );
}

function Swatch(props: {
  readonly series: number;
  readonly hatch: string;
  readonly points: boolean;
}) {
  const kind = props.series % 3;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 10"
      data-slot="chart-swatch"
      className="inline-block h-2.5 w-4 flex-none"
    >
      {props.points ? (
        <PointMark series={kind} x={8} y={5} />
      ) : (
        <rect
          x="0.75"
          y="0.75"
          width="14.5"
          height="8.5"
          data-slot="chart-bar"
          data-series={String(kind)}
          fill={kind === 1 ? `url(#${props.hatch})` : undefined}
        />
      )}
    </svg>
  );
}

/** Each series by name, beside its swatch: the chart never asks a reader to match colours. */
export function Legend(props: {
  readonly series: readonly { readonly name: string }[];
  readonly hatch: string;
  readonly points?: boolean;
}) {
  return (
    <ul
      data-slot="chart-legend"
      className="m-0 mb-xs flex list-none flex-wrap gap-x-lg gap-y-2xs p-0 text-sm text-ink-2"
    >
      {props.series.map((series, index) => (
        <li key={series.name} className="inline-flex items-center gap-2xs">
          <Swatch
            series={index}
            hatch={props.hatch}
            points={props.points === true}
          />
          {series.name}
        </li>
      ))}
    </ul>
  );
}

/** What was not drawn because it was not reported, by name. */
export function Missing(props: { readonly labels: readonly string[] }) {
  if (props.labels.length === 0) return null;
  return (
    <p data-slot="chart-missing" className="m-0 text-sm text-muted">
      Not drawn, not reported: {props.labels.join(", ")}
    </p>
  );
}
