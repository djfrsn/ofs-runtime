/**
 * The parts the Metrics page added to the kit, as the design's board has them: a number on a card
 * of its own, the parts of a whole and counts by name as bars, a table of a few numbers, rows that
 * open, the row of filters, and a tab of the design that is not built.
 */
import { IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import {
  type BenchSection,
  type BenchState,
  useHeld,
} from "../workbench/bench.tsx";
import { Grid, Stack } from "./layout.tsx";
import {
  Figures,
  Kpi,
  MetricCard,
  MetricNote,
  NotBuiltWords,
} from "./metric.tsx";
import { BarRows, Shares } from "./metric-bars.tsx";
import { FilterPill, FilterRow, Segments } from "./metric-filter.tsx";
import { FigureTable, OpeningRows } from "./metric-table.tsx";
import { LONG, TASKS, UNBROKEN } from "./samples.ts";
import { Tabs } from "./tabs.tsx";

const AGAINST = "previous 90 days";

const ENDED = [
  { id: "completed", label: "Completed", count: 386, tone: "ok", to: TASKS },
  { id: "failed", label: "Failed", count: 23, tone: "fail", to: TASKS },
  { id: "cancelled", label: "Cancelled", count: 11, tone: "off", to: TASKS },
] as const;

function Chosen(props: { readonly look?: "underline" | "pill" | "head" }) {
  const [value, setValue] = useHeld("reliability");
  return (
    <Tabs
      label="Kinds of measures"
      value={value}
      onChange={setValue}
      {...(props.look !== undefined && { look: props.look })}
      {...(props.look === "head" && {
        head: {
          title: "A page",
          end: (
            <IconButton
              framed
              label="About this page"
              icon={<Icon name="info" />}
            />
          ),
        },
      })}
      items={[
        {
          value: "efficiency",
          label: "Efficiency",
          content: null,
          disabled: true,
          hint: "Not built yet",
        },
        {
          value: "reliability",
          label: "Reliability",
          content: "How tasks ended.",
        },
      ]}
    />
  );
}

function Split() {
  const [value, setValue] = useHeld("adapter");
  return (
    <Segments
      label="Split by"
      value={value}
      onChoose={setValue}
      items={["None", "Worker", "Model", "Adapter"].map((label) => ({
        value: label.toLowerCase(),
        label,
      }))}
    />
  );
}

function Filters() {
  const [worker, setWorker] = useHeld("");
  const [range, setRange] = useHeld("90d");
  const all = [{ value: "", label: "All" }];
  return (
    <FilterRow
      end={
        <FilterPill
          label="Range"
          icon="clock"
          value={range}
          onChoose={setRange}
          choices={[
            { value: "7d", label: "Last 7 days" },
            { value: "90d", label: "Last 90 days" },
          ]}
        />
      }
    >
      <FilterPill
        label="Repo"
        choices={all}
        value=""
        onChoose={setWorker}
        notBuilt
      />
      <FilterPill
        label="Worker"
        value={worker}
        onChoose={setWorker}
        choices={[...all, { value: "reviewer", label: "reviewer" }]}
      />
    </FilterRow>
  );
}

const METRICS_PARTS_STATES: readonly BenchState[] = [
  {
    name: "Kpi, a change for the better and for the worse",
    draw: () => (
      <Grid columns={4} gap="medium">
        <Kpi
          label="Tasks finished"
          detail="Tasks whose last terminal event in the range set a final status."
          value="420"
          to={TASKS}
          shift={{ text: "12%", went: "up", tone: "good", against: AGAINST }}
          note="23 failed · 11 cancelled"
        />
        <Kpi
          label="Median time to completion"
          value="48m"
          shift={{ text: "6m", went: "up", tone: "bad", against: AGAINST }}
          note="90th percentile 3h 10m"
        />
        <Kpi
          label="Done autonomously"
          value="64%"
          shift={{ text: "–", against: AGAINST }}
          note="247 of 386 completed tasks"
        />
        <Kpi
          label="Interventions per task"
          value="0.21"
          shift={{ text: "new", went: "up", against: AGAINST }}
          note="88 across 420 finished tasks"
        />
      </Grid>
    ),
  },
  {
    name: "Kpi, loading, not recorded and long",
    draw: () => (
      <Grid columns={3} gap="medium">
        <Kpi
          label="Tasks finished"
          value={null}
          state={{ kind: "loading" }}
          holds={["shift", "note"]}
        />
        <Kpi
          label="Median time to completion"
          value={null}
          note="No task completed"
        />
        <Kpi label={LONG} detail={LONG} value="1,234,567" note={UNBROKEN} />
      </Grid>
    ),
  },
  {
    name: "Kpi, what it means, focus",
    force: "focus",
    draw: () => (
      <Kpi
        label="Failed"
        detail="Tasks whose last event set failed."
        value="6"
      />
    ),
  },
  {
    name: "Card with the parts of a whole",
    draw: () => (
      <MetricCard
        title="Finished tasks"
        under="Every task that reached an end in the range, by how it ended"
      >
        <Shares parts={ENDED} />
      </MetricCard>
    ),
  },
  {
    name: "Card with numbers side by side and a link that is not built",
    draw: () => (
      <MetricCard
        title="Time to completion"
        under="386 completed tasks"
        foot={
          <>
            Wall time from start to finish.{" "}
            <NotBuiltWords text="Show the slowest" />
          </>
        }
      >
        <Figures
          items={[
            { name: "Median", value: "48m" },
            { name: "90th percentile", value: null },
          ]}
        />
      </MetricCard>
    ),
  },
  {
    name: "Counts by name as bars, and none",
    draw: () => (
      <Stack>
        <BarRows
          label="Rework by stage"
          empty="No stage was visited twice."
          rows={[
            { id: "review", name: "review", count: 23, to: TASKS },
            { id: "long", name: UNBROKEN, count: 14, to: TASKS },
            { id: "spec", name: "spec", count: 2 },
          ]}
        />
        <BarRows
          label="Failed checks by name"
          tone="fail"
          names="wide"
          empty="No check failed."
          rows={[{ id: "test", name: "npm test", count: 12, to: TASKS }]}
        />
        <BarRows label="Nothing" rows={[]} empty="No check failed." />
      </Stack>
    ),
  },
  {
    name: "Table with the trend of each row",
    draw: () => (
      <FigureTable
        label="Quality by worker"
        empty="No task has a value in this range."
        columns={[
          { id: "name", label: "Worker" },
          { id: "tasks", label: "Tasks reviewed", end: true },
          { id: "trend", label: "Trend" },
        ]}
        rows={[
          {
            id: "a",
            cells: {
              name: { kind: "mono", text: "implementer" },
              tasks: { kind: "figure", text: "358", to: TASKS },
              trend: { kind: "trend", values: [3, 5, 4, null, 6, 9] },
            },
          },
          {
            id: "b",
            cells: {
              name: { kind: "mono", text: UNBROKEN },
              tasks: { kind: "figure", text: "–" },
              trend: { kind: "trend", values: [null, null] },
            },
          },
        ]}
      />
    ),
  },
  {
    name: "Table of a few numbers",
    draw: () => (
      <FigureTable
        label="Tasks by adapter"
        empty="No task finished in this range."
        columns={[
          { id: "name", label: "Adapter" },
          { id: "tasks", label: "Tasks", end: true },
          { id: "time", label: "Median time", end: true },
          { id: "ended", label: "", said: "How they ended" },
        ]}
        rows={[
          {
            id: "a",
            cells: {
              name: { kind: "mono", text: "claude-code" },
              tasks: { kind: "figure", text: "358", to: TASKS },
              time: { kind: "text", text: "46m" },
              ended: { kind: "shares", label: "386 completed", parts: ENDED },
            },
          },
          {
            id: "b",
            cells: {
              name: { kind: "mono", text: UNBROKEN },
              tasks: { kind: "figure", text: "0" },
              time: { kind: "quiet", text: "–" },
              ended: { kind: "shares", label: "none", parts: [] },
            },
          },
        ]}
      />
    ),
  },
  {
    name: "Rows that open",
    draw: () => (
      <OpeningRows
        head={["Kind of request", "Denied", "In"]}
        empty="No request of an agent was refused."
        rows={[
          {
            id: "install",
            name: "Install a package",
            count: "9",
            to: TASKS,
            within: "6 tasks",
            lines: ["npm install left-pad", UNBROKEN],
            commands: ["npm install left-pad"],
          },
          {
            id: "push",
            name: LONG,
            count: "2",
            within: "1 task",
            lines: ["git push"],
            commands: ["git push"],
          },
        ]}
      />
    ),
  },
  { name: "Filters, one not built, and the range", draw: () => <Filters /> },
  { name: "Segments", draw: () => <Split /> },
  {
    name: "One line under the cards",
    draw: () => <MetricNote text="Counts come from each task's log." />,
  },
  { name: "Tabs, one not built yet", draw: () => <Chosen /> },
  { name: "Pill tabs, one not built yet", draw: () => <Chosen look="pill" /> },
  {
    name: "The head of a page, with its tabs",
    draw: () => <Chosen look="head" />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "metrics-parts",
    title: "Metric parts",
    // After the chart, where it stood in the list.
    order: 395,
    states: METRICS_PARTS_STATES,
    // Cards of a page: none of them stands in a card.
    on: ["window"],
  },
];
