/** Kit page: a table whose header sorts, with row headers, a hidden caption and a footer. */
import { useState } from "react";
import { costText } from "../../format.ts";
import { Icon } from "../../kit/icons.tsx";
import { type Column, Table } from "../../kit/table.tsx";
import { SAMPLE_COSTS, type SampleRow } from "./samples.ts";

const ROWS: readonly SampleRow[] = [
  { id: "t-d4", title: "Rename the settings page", cost: SAMPLE_COSTS.partly },
  { id: "t-e5", title: "Cache the build", cost: SAMPLE_COSTS.reported },
  { id: "t-f6", title: "Retry the upload", cost: SAMPLE_COSTS.unreported },
];

function byCost(rows: readonly SampleRow[], on: boolean): readonly SampleRow[] {
  if (!on) return rows;
  return rows.toSorted((a, b) => (b.cost.usd ?? -1) - (a.cost.usd ?? -1));
}

function sortedColumns(
  on: boolean,
  onToggle: () => void,
): readonly Column<SampleRow>[] {
  return [
    {
      key: "id",
      header: "Task",
      rowHeader: true,
      className: "w-24",
      cell: (row) => <span className="font-mono">{row.id}</span>,
    },
    { key: "title", header: "Request", cell: (row) => row.title },
    {
      key: "cost",
      header: "Cost",
      numeric: true,
      sort: on ? "descending" : undefined,
      headerNode: (
        <button
          type="button"
          aria-pressed={on}
          onClick={onToggle}
          className="focus-ring inline-flex cursor-pointer items-center gap-3xs rounded-button frame-button border-transparent bg-transparent p-0 text-sm font-semibold text-ink-2"
        >
          Cost
          <Icon name="chevron" size={11} />
        </button>
      ),
      cellAttributes: (row) => ({ "data-cost": row.cost.usd ?? "none" }),
      cell: (row) => costText(row.cost).main,
    },
  ];
}

export function SortedTable() {
  const [on, setOn] = useState(false);
  const columns = sortedColumns(on, () => setOn(!on));
  return (
    <Table
      caption="Table with a sort button, row headers and a hidden caption"
      captionHidden
      data-kit="sorted"
      columns={columns}
      rows={byCost(ROWS, on)}
      rowKey={(row) => row.id}
      rowAttributes={(row) => ({ "data-row": row.id })}
      empty="No task."
      footer={
        <p className="m-0 frame-t border-line px-md py-xs text-sm text-muted">
          A footer inside the frame: {ROWS.length} tasks.
        </p>
      }
    />
  );
}
