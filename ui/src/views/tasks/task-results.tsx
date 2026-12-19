/**
 * What the filters leave: the table or the board, or why there is nothing. A home with no task
 * at all and a filter that matches nothing say different things.
 */
import type {
  TaskRowView,
  TasksResponse,
} from "../../../../src/ui/server/api-types.ts";
import { plural } from "../../format.ts";
import { Button } from "../../kit/button.tsx";
import { EmptyState } from "../../kit/empty-state.tsx";
import { type Filters, tasksAddress } from "./filters.ts";
import { TaskBoard } from "./task-board.tsx";
import { TaskTable } from "./task-table.tsx";

/** `?ids=` came from a number of the Numbers view or a pattern of the Improve view: say so. */
export function IdsNote(props: {
  readonly count: number;
  readonly onClear: () => void;
}) {
  return (
    <p
      data-slot="ids-note"
      className="m-0 mt-sm flex flex-wrap items-center gap-sm text-sm text-muted"
    >
      These are the {plural(props.count, "task")} behind one number or one
      pattern.
      <Button variant="quiet" onPress={props.onClear}>
        Show every task again
      </Button>
    </p>
  );
}

export function TaskResults(props: {
  readonly data: TasksResponse;
  readonly rows: readonly TaskRowView[];
  readonly filters: Filters;
  readonly onFilters: (filters: Filters) => void;
}) {
  const { data, rows, filters } = props;
  if (data.tasks.length === 0) {
    return (
      <EmptyState
        title="No task yet"
        text="Hand a factory some work; its tasks appear here as they run."
        commands={[
          'ofs run "<what you want done>"',
          'ofs run --detach "<request>"   # queue it for a runtime process',
        ]}
      />
    );
  }
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No task matches these filters"
        text="Change or clear the filters above."
      />
    );
  }
  if (filters.layout === "board") {
    return (
      <TaskBoard
        rows={rows}
        stages={data.stages}
        now={data.now}
        runtimeAlive={data.runtimeAlive}
      />
    );
  }
  return (
    <TaskTable
      rows={rows}
      now={data.now}
      runtimeAlive={data.runtimeAlive}
      rework={data.definitions.rework}
      sort={filters.sort}
      onSort={(sort) => props.onFilters({ ...filters, sort })}
      resetKey={tasksAddress(filters)}
    />
  );
}
