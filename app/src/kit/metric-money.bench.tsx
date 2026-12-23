/**
 * The parts the Spend and the Efficiency tabs of Metrics added to the kit, as the design's boards
 * have them: a number that is a lower bound, amounts by name as bars, a value for each week as a
 * line and as columns, and the cells of a table of costs.
 */
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Grid, Stack } from "./layout.tsx";
import { Kpi, MetricCard } from "./metric.tsx";
import { AmountRows, PartsLegendOff } from "./metric-money.tsx";
import { FigureTable } from "./metric-table.tsx";
import { LONG, TASKS, UNBROKEN } from "./samples.ts";
import { type PlotWeek, WeekPlot } from "./week-plot.tsx";

const WHY =
  "A turn whose adapter reports no cost is never counted as zero, so the sum is a lower bound.";

const SEEN: readonly (readonly [string, number | null, number])[] = [
  ["Oct 20", 5.04, 8],
  ["Oct 27", 5.12, 7],
  ["Nov 3", 5.47, 9],
  ["Nov 10", null, 0],
  ["Nov 17", 5.62, 9],
  ["Nov 24", 5.0, 7],
  ["Dec 1", 4.67, 7],
];

const WEEKS: readonly PlotWeek[] = SEEN.map(([name, value, count], at) => ({
  name,
  value,
  said: value === null ? "none merged" : `≥ $${value.toFixed(2)}`,
  count: String(count),
  running: at === SEEN.length - 1,
}));

const tick = (usd: number) => `$${usd}`;

const plot = (
  kind: "line" | "columns",
  weeks: readonly PlotWeek[],
  title = "Cost per merged PR",
) => (
  <MetricCard title={title} under="Weekly">
    <WeekPlot
      title="Cost per merged PR by week"
      kind={kind}
      weeks={weeks}
      valued="Cost per merged PR"
      counted="Merged PRs"
      tick={tick}
      empty="No merge is recorded in this range."
    />
  </MetricCard>
);

const PARTS_LABEL = "The shares of tokens, tools and compute in the cost";

const STATES: readonly BenchState[] = [
  {
    name: "Kpi, a lower bound and what it leaves out",
    draw: () => (
      <Grid columns={3}>
        <Kpi
          label="Cost per merged PR"
          detail="The cost the turns of the merged tasks reported, for each of them."
          value="≥ $4.86"
          shift={{
            went: "down",
            tone: "good",
            text: "11%",
            against: "previous 90 days",
          }}
          caveat={{
            text: "plus ~$19.24 estimated over 68 turns · 34 turns reported no cost",
            detail: WHY,
          }}
        />
        <Kpi
          label="Scorer spend"
          detail="What the judges' turns reported."
          value={null}
          note="No scorer judged a task in this range"
        />
        <Kpi
          label={LONG}
          detail={LONG}
          value="≥ $1,234,567"
          caveat={{ text: LONG, detail: LONG }}
        />
      </Grid>
    ),
  },
  {
    name: "A value for each week as a line, one week without",
    draw: () => plot("line", WEEKS),
  },
  {
    name: "A value for each week as columns, the last still running",
    draw: () => plot("columns", WEEKS, "Spend by week"),
  },
  {
    name: "Weeks, one alone and none",
    draw: () => (
      <Stack>
        {plot("line", WEEKS.slice(0, 1), "One week alone")}
        {plot("columns", [], "No week")}
      </Stack>
    ),
  },
  {
    name: "Amounts by name as bars: estimated, not reported, and a line under them",
    draw: () => (
      <MetricCard title="Spend by model" under="Stages and scorers together">
        <AmountRows
          label="Spend by model"
          rows={[
            {
              id: "a",
              name: "claude-opus-5-5",
              mono: true,
              amount: "$360",
              share: 1,
              series: 1,
              to: TASKS,
            },
            {
              id: "b",
              name: "reviewer",
              mono: true,
              aside: "140 tasks",
              amount: "$131",
              share: 0.36,
              series: 3,
            },
            {
              id: "c",
              name: "gpt-6.2-sol",
              mono: true,
              amount: "~$19.24",
              share: 0.05,
              look: "estimated",
              series: 4,
            },
            {
              id: "d",
              name: UNBROKEN,
              mono: true,
              aside: LONG,
              amount: "≥ $1,234,567",
              share: 0.5,
              series: 2,
            },
            {
              id: "e",
              name: "Not reported",
              amount: "34 turns",
              share: 0,
              look: "none",
              series: 0,
            },
          ]}
          foot={{
            name: "Rework",
            words: "61 stage visits above one",
            amount: "≥ $95.93",
            to: TASKS,
          }}
          empty="No turn returned in this range."
        />
      </MetricCard>
    ),
  },
  {
    name: "Amounts by name, none",
    draw: () => (
      <MetricCard title="Spend by worker" under="No turn in the range">
        <AmountRows
          label="Spend by model"
          rows={[]}
          empty="No turn returned in this range."
        />
      </MetricCard>
    ),
  },
  {
    name: "Table of costs, the parts of a cost not built",
    draw: () => (
      <MetricCard
        title="Most expensive tasks"
        under="Finished tasks by reported cost"
        action={<PartsLegendOff parts={["Tokens", "Tools", "Compute"]} />}
      >
        <FigureTable
          label="Most expensive tasks"
          columns={[
            { id: "pr", label: "PR", share: 30 },
            { id: "task", label: "Task", share: 24 },
            { id: "model", label: "Model", share: 16 },
            { id: "parts", label: "Tokens / tools / compute", share: 18 },
            { id: "cost", label: "Cost", end: true, share: 12 },
          ]}
          rows={[
            {
              id: "a",
              cells: {
                pr: {
                  kind: "line",
                  text: `#${String(418)}`,
                  to: {
                    kind: "outside",
                    url: "https://example.invalid/pull/418",
                  },
                  aside: "merged",
                },
                task: {
                  kind: "line",
                  lead: "X-cart-session",
                  text: "Keep the cart when a session expires",
                  to: TASKS,
                },
                model: {
                  kind: "line",
                  mono: true,
                  text: "claude-opus-5-5",
                  aside: "+2",
                },
                parts: {
                  kind: "partsOff",
                  label: PARTS_LABEL,
                  recorded: "21.9M in · 423.2K out tokens",
                },
                cost: { kind: "amount", text: "≥ $18.40" },
              },
            },
            {
              id: "b",
              cells: {
                pr: { kind: "quiet", text: "No pull request" },
                task: { kind: "line", lead: UNBROKEN, text: LONG, to: TASKS },
                model: {
                  kind: "line",
                  mono: true,
                  text: UNBROKEN,
                  aside: "+12",
                },
                parts: {
                  kind: "partsOff",
                  label: PARTS_LABEL,
                  recorded: undefined,
                },
                cost: { kind: "amount", text: "not reported" },
              },
            },
          ]}
          empty="No task that finished in this range has a cost."
        />
      </MetricCard>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "metric-money",
    title: "Metric parts: money",
    // After the metric parts.
    order: 396,
    states: STATES,
    // Cards of a page: none of them stands in a card.
    on: ["window"],
  },
];
