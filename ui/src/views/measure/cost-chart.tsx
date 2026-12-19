/**
 * Cost against pass rate, one point per configuration, drawn by the page's own code as SVG (no
 * library), laid out by `chart-layout.ts`. A configuration whose cost nobody reported is not a
 * point at zero: it stands under the chart with the reason. The same values stand in a table
 * beside it, so the drawing is never the only way to read them. The chart is greyscale: each
 * point carries its own name, so no colour has to tell two apart.
 */
import type { BenchRunView } from "../../../../src/ui/web/api-types.ts";
import { type Column, Table } from "../../kit/table.tsx";
import { type ChartLayout, chartLayout } from "./chart-layout.ts";
import { benchCost, benchUsd, pctText } from "../../format.ts";

/** Radius of a point, in the same units as the viewBox. */
const POINT_R = 5;
const TEXT = "fill-muted font-sans text-xs";

function Axes(props: { readonly layout: ChartLayout }) {
  const { plot, xTicks, yTicks, height } = props.layout;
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
            className="stroke-line"
          />
          <text
            x={plot.x - 8}
            y={tick.at + 4}
            textAnchor="end"
            className={TEXT}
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
          className={TEXT}
        >
          {tick.label}
        </text>
      ))}
      <line
        x1={plot.x}
        x2={plot.x}
        y1={plot.y}
        y2={bottom}
        className="stroke-line-strong"
      />
      <line
        x1={plot.x}
        x2={plot.x + plot.width}
        y1={bottom}
        y2={bottom}
        className="stroke-line-strong"
      />
      <text
        x={plot.x + plot.width / 2}
        y={height - 6}
        textAnchor="middle"
        className={TEXT}
      >
        Cost of the trials that reported one (USD)
      </text>
      <text x={plot.x - 8} y={plot.y - 6} textAnchor="start" className={TEXT}>
        Code pass rate
      </text>
    </g>
  );
}

function Drawing(props: { readonly run: BenchRunView }) {
  const points = props.run.chart.points;
  const layout = chartLayout(points);
  const summary = points
    .map(
      (p) =>
        `${p.configuration}: ${benchUsd(p.costUsd)}, ${pctText(p.passRate)}`,
    )
    .join("; ");
  return (
    <svg
      data-slot="chart"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={layout.width}
      height={layout.height}
      role="img"
      aria-label={`Cost against pass rate, one point per configuration. ${summary}`}
      focusable="false"
      className="block h-auto max-w-full rounded-table frame border-line bg-surface"
    >
      <Axes layout={layout} />
      <g data-slot="chart-points">
        {layout.points.map((point) => (
          <g key={point.configuration}>
            <circle
              data-slot="chart-point"
              data-point={point.configuration}
              cx={point.x}
              cy={point.y}
              r={POINT_R}
              strokeWidth={1.5}
              className="fill-ink stroke-surface"
            />
            <text
              x={point.x + POINT_R + 4}
              y={point.y + 4}
              textAnchor="start"
              paintOrder="stroke"
              strokeWidth={3}
              strokeLinejoin="round"
              className="fill-ink-2 stroke-surface font-sans text-xs"
            >
              {point.configuration}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

interface ChartRow {
  readonly name: string;
  readonly cost: string;
  readonly rate: string;
}

const COLUMNS: readonly Column<ChartRow>[] = [
  {
    key: "name",
    header: "Configuration",
    cell: (row) => <span className="font-mono">{row.name}</span>,
  },
  { key: "cost", header: "Cost (USD)", numeric: true, cell: (row) => row.cost },
  {
    key: "rate",
    header: "Code pass rate",
    numeric: true,
    cell: (row) => row.rate,
  },
];

export function CostChart(props: { readonly run: BenchRunView }) {
  const { run } = props;
  const rows = run.configurations.map(
    (c): ChartRow => ({
      name: c.name,
      cost: benchCost(c.costUsd),
      rate: c.notRunReason === undefined ? pctText(c.codePassRate) : "not run",
    }),
  );
  return (
    <div
      data-slot="chart-box"
      className="grid items-start gap-md lg:grid-cols-[minmax(0,max-content)_minmax(0,1fr)]"
    >
      <div className="min-w-0">
        {run.chart.points.length > 0 ? (
          <Drawing run={run} />
        ) : (
          <p className="m-0 text-muted">
            No configuration of this run reported both a cost and a pass rate,
            so there is nothing to draw.
          </p>
        )}
        {run.chart.omitted.length > 0 ? (
          <ul
            data-slot="chart-omitted"
            data-chart="omitted"
            className="m-0 mt-xs list-none p-0 text-sm"
          >
            {run.chart.omitted.map((o) => (
              <li key={o.configuration} className="py-3xs break-words">
                <span className="font-mono">{o.configuration}</span>
                <span className="text-muted"> — {o.reason}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div data-chart="table" className="min-w-0">
        <Table
          caption="The same values as the chart, as text."
          columns={COLUMNS}
          rows={rows}
          rowKey={(row) => row.name}
          empty="This run has no configuration."
        />
      </div>
    </div>
  );
}
