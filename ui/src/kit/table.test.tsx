import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { type Column, Table } from "./table.tsx";

interface Row {
  readonly id: string;
  readonly cost: number;
  readonly late: boolean;
}

const ROWS: readonly Row[] = [
  { id: "t-1", cost: 2, late: true },
  { id: "t-2", cost: 1, late: false },
];

const COLUMNS: readonly Column<Row>[] = [
  {
    key: "id",
    header: "Task",
    rowHeader: true,
    className: "w-24",
    cellSlot: "task-id",
    cell: (row) => row.id,
  },
  {
    key: "cost",
    header: "Cost",
    numeric: true,
    sort: "descending",
    headerNode: <button type="button">Cost</button>,
    cellTitle: (row) => `cost of ${row.id}`,
    cellClassName: (row) => row.late && "rule-l",
    cellAttributes: (row) => ({ "data-cost": row.cost }),
    cell: (row) => `$${row.cost}`,
  },
];

test("a header may be a node and say how the column sorts; a column may hold the row headers", () => {
  render(
    <Table
      caption="Tasks by cost"
      captionHidden
      columns={COLUMNS}
      rows={ROWS}
      rowKey={(row) => row.id}
      rowAttributes={(row) => ({ "data-late": row.late ? "true" : undefined })}
      empty="No task."
      data-list="tasks"
      className="table-fixed"
      footer={<p>2 tasks</p>}
      slot="bench-grid"
    />,
  );
  const table = screen.getByRole("table", { name: "Tasks by cost" });
  expect(table.getAttribute("data-list")).toBe("tasks");
  expect(table.getAttribute("data-slot")).toBe("bench-grid");
  expect(table.className).toContain("table-fixed");
  expect(table.querySelector("caption")?.className).toBe("sr-only");

  const [task, cost] = screen.getAllByRole("columnheader");
  expect(task?.getAttribute("aria-sort")).toBeNull();
  expect(task?.className).toContain("w-24");
  expect(cost?.getAttribute("aria-sort")).toBe("descending");
  expect(cost?.querySelector("button")?.textContent).toBe("Cost");

  const rowHeaders = screen.getAllByRole("rowheader");
  expect(rowHeaders.map((cell) => cell.textContent)).toEqual(["t-1", "t-2"]);
  expect(rowHeaders[0]?.getAttribute("scope")).toBe("row");
  expect(rowHeaders[0]?.getAttribute("data-slot")).toBe("task-id");

  const [first, second] = screen.getAllByRole("row").slice(1);
  expect(first?.getAttribute("data-late")).toBe("true");
  expect(first?.getAttribute("data-slot")).toBe("table-row");
  expect(second?.getAttribute("data-late")).toBeNull();
  const firstCost = first?.querySelector("td");
  expect(firstCost?.getAttribute("title")).toBe("cost of t-1");
  expect(firstCost?.getAttribute("data-cost")).toBe("2");
  expect(firstCost?.getAttribute("data-slot")).toBe("table-cell");
  expect(firstCost?.className).toContain("rule-l");
  expect(second?.querySelector("td")?.className).not.toContain("rule-l");
  expect(screen.getByText("2 tasks").parentElement?.dataset["slot"]).toBe(
    "table-frame",
  );
});

test("a caption is shown unless hidden", () => {
  render(
    <Table
      caption="Shown"
      columns={COLUMNS}
      rows={[]}
      rowKey={(row) => row.id}
      empty="No task."
    />,
  );
  expect(screen.getByText("Shown").className).not.toBe("sr-only");
});
