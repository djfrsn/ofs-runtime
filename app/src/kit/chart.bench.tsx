import {
  type BenchState,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import type { ChartData } from "./chart-data.ts";
import { Chart } from "./chart.tsx";
import { LONG } from "./samples.ts";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"];

/** Five series, so that every colour and every shape is on the page. */
const SERIES = [
  { label: "Succeeded", values: [4, 6, 3, 7, 5] },
  { label: "Sent back", values: [2, 3, null, 1, 2] },
  { label: "Failed", values: [1, 0, 2, 1, null] },
  { label: "Cancelled", values: [3, 1, 1, 2, 4] },
  { label: "Waiting", values: [5, 2, 4, 3, 1] },
];

const runs = (kind: "bars" | "stacked" | "line"): ChartData => ({
  kind,
  categories: DAYS,
  series: SERIES,
});

const NONE: ChartData = {
  kind: "bars",
  categories: [],
  series: SERIES.slice(0, 2).map(({ label }) => ({ label, values: [] })),
};

/** Other numbers for each press: the bars change in place and are not drawn from nothing again. */
function Changes(props: { readonly surface: string }) {
  const [more, setMore] = useHeld(0);
  return (
    <>
      <Chart
        title="Tasks a day"
        axis="Day"
        data={{
          kind: "bars",
          categories: DAYS,
          series: SERIES.slice(0, 2).map(({ label, values }) => ({
            label,
            values: values.map((value) => value && value + more),
          })),
        }}
      />
      <Button dense onClick={() => setMore(more + 1)}>
        Other numbers on the {props.surface}
      </Button>
    </>
  );
}

const five = (kind: "bars" | "stacked" | "line") => () => (
  <Chart title="Tasks a day by outcome" axis="Day" data={runs(kind)} />
);

/** As with the pointer on the second day. */
const pointedAt = (kind: "bars" | "line") => () => (
  <Chart
    title="Tasks a day by outcome"
    axis="Day"
    data={runs(kind)}
    firstShown={1}
  />
);

const CHART_STATES: readonly BenchState[] = [
  { name: "Bars", draw: (surface) => <Changes surface={surface} /> },
  { name: "All series", draw: five("bars") },
  { name: "Stacked bars", draw: five("stacked") },
  { name: "Line", draw: five("line") },
  {
    name: "Distribution",
    draw: () => (
      <Chart
        title="How long tasks take"
        axis="Minutes"
        data={{
          kind: "distribution",
          counted: "Tasks",
          bins: [3, 9, 14, 6, 2, 0, 1].map((count, index) => ({
            from: index * 10,
            to: (index + 1) * 10,
            count,
          })),
        }}
      />
    ),
  },
  { name: "Focus", force: "focus", draw: five("line") },
  { name: "Hover", force: "hover", draw: pointedAt("line") },
  { name: "Hover on bars", force: "hover", draw: pointedAt("bars") },
  { name: "Pressed", force: "pressed", draw: five("line") },
  {
    name: "Table open",
    draw: () => (
      <Chart
        title="Tasks a day by outcome"
        axis="Day"
        data={runs("bars")}
        firstOpen
      />
    ),
  },
  {
    name: "More than five series",
    draw: () => (
      <Chart
        title="Tasks a day by outcome"
        axis="Day"
        data={{
          kind: "line",
          categories: DAYS,
          series: [
            ...SERIES,
            { label: "Skipped", values: [0, 1, 0, 2, 1] },
            { label: "Paused", values: [1, 1, 0, 0, 3] },
          ],
        }}
      />
    ),
  },
  {
    name: "Loading",
    draw: () => (
      <Chart
        title="Tasks a day"
        axis="Day"
        data={NONE}
        state={{ kind: "loading" }}
      />
    ),
  },
  {
    name: "Empty",
    draw: () => (
      <Chart
        title="Tasks a day"
        axis="Day"
        data={NONE}
        empty="No task ended in these 5 days"
      />
    ),
  },
  {
    name: "Error",
    draw: () => (
      <Chart
        title="Tasks a day"
        axis="Day"
        data={NONE}
        state={{
          kind: "error",
          message: "The store could not be read. Reload the page.",
        }}
      />
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <Chart
        title={LONG}
        axis="Stage"
        unit="minutes"
        data={{
          kind: "bars",
          categories: ["implementation-checkpoint", "review"],
          series: [{ label: LONG, values: [12, 1204] }],
        }}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "chart", title: "Chart", order: 390, states: CHART_STATES },
];
