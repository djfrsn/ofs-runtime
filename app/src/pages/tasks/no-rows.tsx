/** In the place of the list when it has no row: why, and the way back to more of them. */
import { Button } from "../../kit/button.tsx";
import { Empty } from "../../kit/data-state.tsx";
import {
  type Filters,
  type Finisher,
  NO_FILTERS,
  narrowed,
  type TabId,
} from "./filters.ts";

/** Why a tab has no row, when nothing else narrows the list. */
const NONE = {
  all: "This factory has no task.",
  waiting_gate: "No task waits on you.",
  running: "No task is running.",
  waiting: "No task is waiting.",
  queued: "No task is queued.",
  held: "No task is held.",
  completed: "No task has completed.",
  failed: "No task has failed.",
  blocked: "No task is blocked.",
  cancelled: "No task was cancelled.",
} satisfies Record<TabId, string>;

/** Why the tab of complete tasks is empty with one of the finishers chosen. */
const NONE_BY = {
  all: NONE.completed,
  factory: "The factory has finished no task alone.",
  hand: "No task was finished by hand.",
} satisfies Record<Finisher, string>;

export function NoRows(props: {
  readonly filters: Filters;
  readonly set: (change: Partial<Filters>) => void;
  /** The board is without the finished tasks: one of those may match. */
  readonly unfinished: boolean;
}) {
  const { filters, set, unfinished } = props;
  if (!narrowed(filters))
    return (
      <Empty
        what={filters.by === "all" ? NONE[filters.tab] : NONE_BY[filters.by]}
        next="A task that comes to this state appears here by itself."
      />
    );
  return (
    <Empty
      what={`No ${unfinished ? "unfinished " : ""}task matches the search and the filters.`}
      next={
        unfinished
          ? "Search for less, or turn on Show finished tasks."
          : "Search for less, or show every task of this tab."
      }
      action={
        <Button
          onClick={() =>
            set({ ...NO_FILTERS, tab: filters.tab, by: filters.by })
          }
        >
          Clear the search and the filters
        </Button>
      }
    />
  );
}
