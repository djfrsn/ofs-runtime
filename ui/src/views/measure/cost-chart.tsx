/**
 * Cost against pass rate, one point per configuration, drawn by the kit's point chart. A
 * configuration whose cost nobody reported is not a point at zero: the server leaves it out, and
 * it stands under the chart with the reason. The same values stand in a table beside it, so the
 * drawing is never the only way to read them. Each point carries its own name, so no colour has
 * to tell two apart.
 */
import type { BenchRunView } from "../../../../src/ui/server/api-types.ts";
import type { PointAxes } from "../../kit/chart-layout.ts";
import { PointChart } from "../../kit/charts.tsx";
import { type Column, Table } from "../../kit/table.tsx";
import { benchCost, benchUsd, pctText } from "../../format.ts";

/** A cost on the axis: enough decimals to tell two ticks apart. */
function costTick(value: number, max: number): string {
  const digits = max < 0.1 ? 4 : max < 10 ? 2 : 0;
  return `$${value.toFixed(digits)}`;
}

/**
 * The axes: cost from 0 to a round number at or above the highest cost, and the pass rate always
 * the whole of 0 to 100%, because a share has a known range and a stretched one invites a reader
 * to see a difference that is not there.
 */
export const COST_AXES: PointAxes = {
  xTick: costTick,
  yTick: (value) => pctText(value),
  yMax: 1,
};

function Drawing(props: { readonly run: BenchRunView }) {
  const points = props.run.chart.points;
  const summary = points
    .map(
      (p) =>
        `${p.configuration}: ${benchUsd(p.costUsd)}, ${pctText(p.passRate)}`,
    )
    .join("; ");
  return (
    <PointChart
      title="Cost against pass rate, one point per configuration"
      tableNote={summary}
      data={points.map((p) => ({
        key: p.configuration,
        label: p.configuration,
        x: p.costUsd,
        y: p.passRate,
      }))}
      axes={COST_AXES}
      xName="Cost of the trials that reported one (USD)"
      yName="Code pass rate"
    />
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
      className="grid items-start gap-md lg:grid-cols-2"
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
