import { type BenchState, Held } from "../workbench/bench.tsx";
import { Chart } from "./chart.tsx";
import { ChoiceFilter, type Range, RangeFilter } from "./filter.tsx";
import { Stack } from "./layout.tsx";
import type { DataState } from "./notice.tsx";
import { LONG } from "./samples.ts";
import { Table } from "./table.tsx";

const OPTIONS = [
  { id: "web", label: "web" },
  { id: "api", label: "api" },
];

interface Chosen {
  readonly blueprint: string | null;
  readonly minutes: Range;
}
const ANY: Chosen = { blueprint: null, minutes: { from: null, to: null } };

const TASKS = [
  { name: "X-login", blueprint: "web", minutes: 12 },
  { name: "X-search", blueprint: "web", minutes: 48 },
  { name: "X-export", blueprint: "api", minutes: 31 },
  { name: "X-limits", blueprint: "api", minutes: 75 },
];

/** A view with filters: it narrows its table and its chart by what is chosen. */
function FilteredView(props: {
  readonly surface: string;
  readonly chosen: Chosen;
  readonly choose: (next: Chosen) => void;
}) {
  const { chosen, choose } = props;
  const { blueprint, minutes } = chosen;
  const left = TASKS.filter(
    (task) =>
      (blueprint === null || task.blueprint === blueprint) &&
      (minutes.from === null || task.minutes >= minutes.from) &&
      (minutes.to === null || task.minutes <= minutes.to),
  );
  return (
    <Stack>
      <ChoiceFilter
        label="Blueprint"
        options={OPTIONS}
        value={blueprint}
        onChange={(next) => choose({ ...chosen, blueprint: next })}
      />
      <RangeFilter
        label="Time"
        unit="minutes"
        value={minutes}
        onChange={(next) => choose({ ...chosen, minutes: next })}
      />
      <Table
        label={`Tasks of the filter, ${props.surface}`}
        columns={[
          { id: "name", label: "Task", type: "text" },
          { id: "minutes", label: "Minutes", type: "number", size: "medium" },
        ]}
        rows={left.map((task) => ({
          id: task.name,
          cells: {
            name: { type: "text", text: task.name },
            minutes: { type: "number", value: task.minutes },
          },
        }))}
        empty="No task is left by the filters"
      />
      <Chart
        title="Minutes a task"
        axis="Task"
        empty="No task is left by the filters"
        data={{
          kind: "bars",
          categories: left.map(({ name }) => name),
          series: [
            { label: "Minutes", values: left.map((task) => task.minutes) },
          ],
        }}
      />
    </Stack>
  );
}

const nothing = () => undefined;

const both = (
  given: { readonly state?: DataState; readonly disabled?: boolean } = {},
) => (
  <Stack>
    <ChoiceFilter
      label="Blueprint"
      options={OPTIONS}
      value="web"
      onChange={nothing}
      {...given}
    />
    <RangeFilter
      label="Time"
      unit="minutes"
      value={{ from: 10, to: 60 }}
      onChange={nothing}
      {...given}
    />
  </Stack>
);

export const FILTER_STATES: readonly BenchState[] = [
  {
    name: "In a view",
    draw: (surface) => (
      <Held
        start={ANY}
        draw={(chosen, choose) => (
          <FilteredView surface={surface} chosen={chosen} choose={choose} />
        )}
      />
    ),
  },
  { name: "Selected", draw: () => both() },
  { name: "Hover", force: "hover", draw: () => both() },
  { name: "Focus", force: "focus", draw: () => both() },
  { name: "Pressed", force: "pressed", draw: () => both() },
  { name: "Disabled", draw: () => both({ disabled: true }) },
  {
    name: "Not a range",
    draw: () => (
      <RangeFilter
        label="Time"
        value={{ from: 60, to: 10 }}
        onChange={nothing}
      />
    ),
  },
  { name: "Loading", draw: () => both({ state: { kind: "loading" } }) },
  {
    name: "Error",
    draw: () =>
      both({
        state: { kind: "error", message: "The choices are not known." },
      }),
  },
  {
    name: "Empty",
    draw: () => (
      <ChoiceFilter
        label="Blueprint"
        options={[]}
        value={null}
        onChange={nothing}
      />
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <ChoiceFilter
        label={LONG}
        options={[{ id: "long", label: LONG }]}
        value="long"
        onChange={nothing}
      />
    ),
  },
];
