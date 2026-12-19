/**
 * The filters above the task list: free text, factory, status and stage, and the choice between
 * the list and the board. A search landmark, so a screen reader can jump to it.
 */
import type { RefObject } from "react";
import type { TasksResponse } from "../../../../src/ui/server/api-types.ts";
import { statusLabel, TASK_STATUSES } from "../../format.ts";
import {
  type FieldOption,
  SearchField,
  SelectField,
} from "../../kit/fields.tsx";
import { SegmentedControl } from "../../kit/segmented.tsx";
import type { Filters, Layout } from "./filters.ts";

type Key = "factory" | "status" | "stage";

/** The options of a select; a value the address names that the list does not know is kept. */
function withCurrent(
  options: readonly FieldOption[],
  value: string,
): FieldOption[] {
  if (value === "" || options.some((option) => option.value === value)) {
    return [...options];
  }
  return [...options, { value, label: value }];
}

export function Toolbar(props: {
  readonly data: TasksResponse;
  readonly filters: Filters;
  readonly onFilters: (filters: Filters) => void;
  readonly text: string;
  readonly onText: (text: string) => void;
  readonly input: RefObject<HTMLInputElement | null>;
}) {
  const { data, filters } = props;
  const set = (key: Key) => (value: string) =>
    props.onFilters({ ...filters, [key]: value });
  const factories = [
    { value: "", label: "All factories" },
    ...data.factories.map((f) => ({ value: f.id, label: f.name })),
  ];
  const statuses = [
    { value: "", label: "All statuses" },
    ...TASK_STATUSES.map((s) => ({ value: s, label: statusLabel(s) })),
  ];
  const stages = [
    { value: "", label: "All stages" },
    ...data.stages.map((s) => ({ value: s, label: s })),
  ];
  return (
    <div
      role="search"
      data-slot="task-filters"
      className="flex flex-wrap items-end gap-sm"
    >
      <SearchField
        id="f-text"
        label="Filter"
        name="Filter tasks by text"
        placeholder="Filter by id, request, factory…   /"
        title="Press / to filter"
        value={props.text}
        onChange={props.onText}
        inputRef={props.input}
        data-filter="tasks"
      />
      <SelectField
        id="f-factory"
        label="Factory"
        value={filters.factory}
        options={withCurrent(factories, filters.factory)}
        onChange={set("factory")}
        basis="narrow"
      />
      <SelectField
        id="f-status"
        label="Status"
        value={filters.status}
        options={withCurrent(statuses, filters.status)}
        onChange={set("status")}
        basis="narrow"
      />
      <SelectField
        id="f-stage"
        label="Stage"
        value={filters.stage}
        options={withCurrent(stages, filters.stage)}
        onChange={set("stage")}
        basis="narrow"
      />
      <SegmentedControl<Layout>
        label="Layout"
        value={filters.layout}
        onChange={(layout) => props.onFilters({ ...filters, layout })}
        segments={[
          { value: "list", label: "List" },
          { value: "board", label: "Board" },
        ]}
      />
    </div>
  );
}
