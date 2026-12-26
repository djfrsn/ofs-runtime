import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { type DataState, READY } from "./data-state.tsx";
import { ListPopover, type PopoverRow, PopoverRows } from "./list-popover.tsx";
import { LONG } from "./samples.ts";
import { StateMark } from "./state-mark.tsx";

const row = (
  id: string,
  text: string,
  other: Partial<PopoverRow> = {},
): PopoverRow => ({
  id,
  of: { text },
  mark: <StateMark state="run" />,
  detail: "Implement",
  end: "14m",
  href: "/workbench",
  current: false,
  ...other,
});

const FEW = [
  row("a", "Add wiki-link autocomplete to the editor", { current: true }),
  row("b", LONG, { detail: "Review", end: "6m" }),
  row("c", "Match note tags in the command palette", {
    of: { text: "Match note tags in the command palette", standIn: true },
    detail: undefined,
    end: "now",
  }),
];

const MANY = Array.from({ length: 24 }, (_, at) =>
  row(String(at), `Task ${at + 1}`),
);

/** Held open in a room of its own, so that no two lie over one another. */
const listed = (
  label: string,
  rows: readonly PopoverRow[],
  state: DataState = READY,
) => (
  <div className="bench-room" data-size="list">
    <ListPopover
      trigger={<Button>{rows.length}</Button>}
      label={label}
      open
      onOpen={() => undefined}
      still
    >
      <PopoverRows
        rows={rows}
        state={state}
        empty="No running tasks"
        all={{ text: "All running", href: "/workbench" }}
        onChoose={() => undefined}
      />
    </ListPopover>
  </div>
);

const STATES: readonly BenchState[] = [
  {
    name: "closed",
    draw: () => (
      <ListPopover
        trigger={<Button>3</Button>}
        label="Closed"
        open={false}
        onOpen={() => undefined}
      >
        {null}
      </ListPopover>
    ),
  },
  {
    name: "open, one is where the reader is",
    draw: () => listed("Three tasks", FEW),
  },
  {
    name: "open, more than it shows at once",
    draw: () => listed("Many tasks", MANY),
  },
  {
    name: "open, not loaded yet",
    draw: () => listed("Awaited tasks", [], { kind: "loading" }),
  },
  {
    name: "open, not answered",
    draw: () =>
      listed("Tasks not read", [], {
        kind: "error",
        message: "The server did not answer",
      }),
  },
  { name: "open, none", draw: () => listed("No tasks", []) },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "list-popover",
    title: "List popover",
    order: 105,
    states: STATES,
    on: ["sidebar"],
  },
];
