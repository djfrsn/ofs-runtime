import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { type Column, nextSort, sorted, type TableRow } from "./table-order.ts";
import { Table } from "./table.tsx";

const COLUMNS: readonly Column[] = [
  { id: "name", label: "Task", type: "text" },
  { id: "cost", label: "Cost", type: "number" },
  { id: "at", label: "Started", type: "time" },
  { id: "trend", label: "Trend", type: "sparkline" },
];

const row = (name: string, cost: number | null, at: string): TableRow => ({
  id: name,
  cells: {
    name: { type: "text", text: name },
    cost: { type: "number", value: cost },
    at: { type: "time", at },
    trend: { type: "sparkline", values: [1, null, 2] },
  },
});

const ROWS = [
  row("X-10", 9, "2026-12-03T00:00:00Z"),
  row("X-9", 10, "2026-12-01T00:00:00Z"),
  row("X-1", null, "2026-12-02T00:00:00Z"),
];

const names = () =>
  [...document.querySelectorAll("tbody tr td:first-child")].map(
    (cell) => cell.textContent,
  );
const ids = (rows: readonly TableRow[]) => rows.map(({ id }) => id);
const said = () => screen.getByRole("status").textContent;
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

test("a column is sorted by its type, and what is missing is last both ways", () => {
  const by = (column: string, direction: "ascending" | "descending") =>
    ids(sorted(ROWS, { column, direction }));
  expect(by("name", "ascending")).toEqual(["X-1", "X-9", "X-10"]);
  expect(by("cost", "ascending")).toEqual(["X-10", "X-9", "X-1"]);
  expect(by("cost", "descending")).toEqual(["X-9", "X-10", "X-1"]);
  expect(by("at", "descending")).toEqual(["X-10", "X-1", "X-9"]);
  expect(ids(sorted(ROWS, null))).toEqual(["X-10", "X-9", "X-1"]);
});

test("a header goes from ascending to descending to the order given", () => {
  const first = nextSort(null, "cost");
  expect(first).toEqual({ column: "cost", direction: "ascending" });
  const second = nextSort(first, "cost");
  expect(second?.direction).toBe("descending");
  expect(nextSort(second, "cost")).toBeNull();
  expect(nextSort(second, "name")?.column).toBe("name");
});

test("a press on a header sorts, and the sort is said", () => {
  render(<Table label="Tasks" columns={COLUMNS} rows={ROWS} />);
  press("Cost");
  expect(names()).toEqual(["X-10", "X-9", "X-1"]);
  const header = screen.getByRole("columnheader", { name: "Cost" });
  expect(header.getAttribute("aria-sort")).toBe("ascending");
  expect(said()).toBe("3 rows, sorted by Cost, ascending");
  press("Cost");
  expect(names()).toEqual(["X-9", "X-10", "X-1"]);
  expect(header.getAttribute("aria-sort")).toBe("descending");
  press("Cost");
  expect(header.getAttribute("aria-sort")).toBe("none");
  expect(said()).toBe("3 rows");
  // A trend has no order, so its header is no button.
  const trend = screen.getByRole("columnheader", { name: "Trend" });
  expect(within(trend).queryByRole("button")).toBeNull();
});

test("pages hold their height, stop at the ends and follow rows that go", () => {
  const table = (rows: readonly TableRow[]) => (
    <Table label="Tasks" columns={COLUMNS} rows={rows} pageSize={2} />
  );
  const { rerender } = render(table(ROWS));
  const previous = screen.getByRole("button", { name: "Previous page" });
  const next = screen.getByRole("button", { name: "Next page" });
  expect(said()).toBe("1 to 2 of 3 rows");
  fireEvent.click(previous);
  expect(said()).toBe("1 to 2 of 3 rows");
  next.focus();
  fireEvent.click(next);
  expect(said()).toBe("3 to 3 of 3 rows");
  // At the end the button is off and keeps the keyboard's place.
  expect(next.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(next);
  const held = document.querySelector(".ofs-table-held");
  expect(held?.getAttribute("style")).toContain("1 * var(--ofs-size-row)");
  rerender(table(ROWS.slice(0, 2)));
  expect(said()).toBe("2 rows");
  expect(screen.getByText("Page 1 of 1")).toBeTruthy();
});

test("a row that is a link has one link over it, and its own links beside it", () => {
  render(
    <Table
      label="Tasks"
      columns={[{ id: "pull", label: "Pull", type: "link" }, ...COLUMNS]}
      rows={[
        {
          id: "inside",
          to: { kind: "inside", path: "/tasks/t-1" },
          cells: {
            name: { type: "text", text: "X-1" },
            pull: {
              type: "link",
              text: "#1",
              to: { kind: "outside", url: "https://example.com/1" },
            },
          },
        },
        {
          id: "refused",
          to: { kind: "inside", path: "//example.com" },
          cells: { name: { type: "text", text: "X-2" } },
        },
        {
          id: "outside",
          to: { kind: "outside", url: "https://example.com/3" },
          cells: { name: { type: "text", text: "X-3" } },
        },
      ]}
    />,
  );
  const links = screen.getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "https://example.com/1",
    "/tasks/t-1",
    "https://example.com/3",
  ]);
  expect(links[1]?.hasAttribute("target")).toBe(false);
  expect(links[2]?.getAttribute("rel")).toBe("noopener noreferrer");
});

test("a text that is cut has its whole text, and a button shows it", () => {
  render(<Table label="Tasks" columns={COLUMNS} rows={ROWS} />);
  expect(screen.getByText("X-9").closest("td")?.getAttribute("title")).toBe(
    "X-9",
  );
  press("Show long text in full");
  expect(screen.getByRole("table").getAttribute("data-whole")).toBe("true");
});

test("long text may be shown in full from the start, and the button says so", () => {
  render(<Table label="Tasks" columns={COLUMNS} rows={ROWS} firstWhole />);
  const button = screen.getByRole("button", { name: "Show long text in full" });
  expect(button.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(button);
  expect(screen.getByRole("table").getAttribute("data-whole")).toBe("false");
});

test("loading holds the rows' height; an empty and a failed table say why", () => {
  const { rerender } = render(
    <Table
      label="Tasks"
      columns={COLUMNS}
      rows={ROWS}
      pageSize={4}
      state={{ kind: "loading" }}
    />,
  );
  expect(screen.getByRole("table").getAttribute("aria-busy")).toBe("true");
  expect(said()).toBe("Loading rows");
  const held = document.querySelector(".ofs-table-held");
  expect(held?.getAttribute("style")).toContain("4 * var(--ofs-size-row)");
  rerender(
    <Table label="Tasks" columns={COLUMNS} rows={[]} empty="No task yet" />,
  );
  expect(screen.getByText("No task yet")).toBeTruthy();
  expect(said()).toBe("0 rows");
  rerender(
    <Table
      label="Tasks"
      columns={COLUMNS}
      rows={ROWS}
      state={{ kind: "error", message: "No store" }}
    />,
  );
  expect(screen.getByText("Error")).toBeTruthy();
  expect(screen.getByText("No store")).toBeTruthy();
  expect(said()).toBe("No rows to show");
});

test("a steady table holds the height of a page with fewer rows and with none", () => {
  const table = (rows: readonly TableRow[]) => (
    <Table label="Tasks" columns={COLUMNS} rows={rows} pageSize={4} steady />
  );
  const { rerender } = render(table(ROWS.slice(0, 1)));
  expect(
    document.querySelector(".ofs-table-held")?.getAttribute("style"),
  ).toContain("3 * var(--ofs-size-row)");
  rerender(table([]));
  expect(document.querySelector(".ofs-table-held")).toBeNull();
  expect(
    document.querySelector(".ofs-table-notice")?.getAttribute("style"),
  ).toContain("4 * var(--ofs-size-row)");
});
