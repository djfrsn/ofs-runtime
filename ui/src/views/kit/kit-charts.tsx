/** Kit page: the charts, each with a value that was not reported, which is listed and not drawn. */
import { BarChart, PointChart, StackChart } from "../../kit/charts.tsx";
import { Group, Specimen } from "./kit-parts.tsx";

const money = (value: number, max: number) =>
  `$${value.toFixed(max < 0.1 ? 3 : 2)}`;
const share = (value: number) => `${Math.round(value * 100)}%`;

export function Charts() {
  return (
    <Group id="kit-charts" title="Charts">
      <Specimen name="BarChart">
        <BarChart
          title="Stage visits above one, by stage"
          data={[
            { key: "implement", label: "implement", value: 7 },
            { key: "review", label: "review", value: 3 },
            {
              key: "a-very-long-stage",
              label: "a-stage-with-a-very-long-name",
              value: 1,
            },
            { key: "plan", label: "plan", value: null },
          ]}
        />
      </Specimen>
      <Specimen name="StackChart: solid, hatched, outline, and a legend in words">
        <StackChart
          title="Finished tasks by adapter, by how they finished"
          series={[
            { name: "completed" },
            { name: "failed" },
            { name: "cancelled" },
          ]}
          data={[
            { key: "claude-code", label: "claude-code", parts: [9, 2, 1] },
            { key: "codex", label: "codex", parts: [4, 3, 0] },
            { key: "local", label: "local", parts: [2, null, 0] },
          ]}
        />
      </Specimen>
      <Specimen name="PointChart: series by outline">
        <PointChart
          title="Cost against pass rate, one point per configuration"
          xName="Cost of the trials that reported one (USD)"
          yName="Code pass rate"
          axes={{ xTick: money, yTick: share, yMax: 1 }}
          series={[{ name: "baseline" }, { name: "candidate" }]}
          data={[
            { key: "opus", label: "opus", x: 0.042, y: 0.9 },
            { key: "haiku", label: "haiku", x: 0.008, y: 0.6, series: 1 },
            { key: "sonnet", label: "sonnet", x: 0.019, y: 0.8, series: 1 },
            { key: "local", label: "local", x: null, y: 0.5 },
          ]}
        />
      </Specimen>
    </Group>
  );
}
