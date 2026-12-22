/** A plugin's view drawn from its data. The Views page itself, in a browser: `test/browser/next/`. */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import {
  checkView,
  COMPONENT_TYPES,
  componentsOf,
} from "../../../src/app/view.ts";
import { SECTIONS } from "../workbench/sections.ts";
import { Workbench } from "../workbench/workbench.tsx";
import every from "./fixtures/every-component.view.json";
import productivity from "./fixtures/productivity.view.json";
import quality from "./fixtures/task-quality.view.json";
import unknown from "./fixtures/unknown-component.view.json";
import type { ViewData } from "./types.ts";
import { View, ViewRefused, type ViewState, ViewSummary } from "./view.tsx";

/** The view as the page is given it. */
function checked(given: unknown): ViewData {
  const result = checkView(given);
  if (!result.ok) throw new Error(JSON.stringify(result.problems));
  return result.view;
}

const viewOf = (...body: unknown[]) =>
  checked({
    id: "example.qa/test",
    attach: "task",
    title: "Test view",
    components: 0,
    body,
  });

const READY: ViewState = { kind: "ready" };

beforeEach(() => {
  // The test DOM lays nothing out, and a timeline of no height draws no rows.
  for (const side of ["clientHeight", "offsetHeight"] as const)
    vi.spyOn(HTMLElement.prototype, side, "get").mockReturnValue(360);
  return () => vi.restoreAllMocks();
});

const rowsOf = (name: string) =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .slice(1)
    .map((row) => row.querySelector("td")?.textContent);

const count = (part: string) => document.querySelectorAll(part).length;
const textOf = (part: string) => document.querySelector(part)?.textContent;
const summaryOfChart = () => textOf(".ofs-chart-summary");
const timesShown = () =>
  [...document.querySelectorAll("time")].map((time) => time.dateTime);

test("the fixture has every component of the set", () => {
  const types = componentsOf(checked(every).body).map(([, { type }]) => type);
  expect(new Set(types)).toEqual(new Set(COMPONENT_TYPES));
});

test("each component is drawn from the data of the file, under the plugin's mark", () => {
  render(<View view={checked(every)} state={READY} />);
  const view = within(
    screen.getByRole("region", { name: "Every component once" }),
  );
  expect(document.querySelector(".kit-source")?.textContent).toBe(
    "From example.set",
  );

  // stack, row, grid and split, with their steps and spans
  expect(count('.ofs-stack[data-gap="large"]')).toBe(1);
  expect(count('.ofs-item[data-size="fill"] h3')).toBe(1);
  expect(count('.ofs-item[data-size="medium"] .kit-pill')).toBe(1);
  expect(
    [...document.querySelectorAll(".ofs-grid > .ofs-item")].map((item) =>
      item.getAttribute("style"),
    ),
  ).toEqual(["--span: 1;", "--span: 2;"]);
  expect(count('.ofs-split[data-first="medium"] > .ofs-pane')).toBe(2);
  // section, card, tabs, divider
  expect(view.getByRole("region", { name: "Last run" })).toBeTruthy();
  expect(count(".kit-box:not(.kit-section) .ofs-stat")).toBe(1);
  expect(view.getByRole("separator")).toBeTruthy();
  // heading, text (a command), keyvalue, badge, progress, status, stat
  expect(
    view.getByRole("heading", { level: 3, name: "Nightly checks" }),
  ).toBeTruthy();
  expect(textOf(".kit-command-text")).toBe("npm run test:nightly");
  expect(view.getByRole("button", { name: /^Copy/ })).toBeTruthy();
  expect(textOf(".ofs-pairs")).toContain("Runnernightly-3");
  expect(view.getByText("Draft")).toBeTruthy();
  expect(
    view
      .getByRole("progressbar", { name: "Suites done" })
      .getAttribute("aria-valuetext"),
  ).toBe("7 of 9");
  expect(view.getByText("One suite is late").previousElementSibling).toEqual(
    document.querySelector('.kit-mark[data-state="warn"]'),
  );
  const stat = within(view.getByRole("group", { name: "Coverage" }));
  expect(stat.getByText("92.5")).toBeTruthy();
  expect(stat.getByRole("link").getAttribute("href")).toBe(
    "/tasks?check=coverage",
  );
  // table, timeline, chart, filter
  expect(rowsOf("Suites")).toEqual(["unit", "browser"]);
  const history = view.getByRole("region", { name: "Suites as they ended" });
  expect(within(history).getAllByRole("listitem")).toHaveLength(2);
  expect(history.textContent).toContain("from outside: example.set");
  expect(summaryOfChart()).toBe(
    "Minutes: 4 minutes to 19 minutes, last 19 minutes.",
  );
  expect(view.getByRole("group", { name: "Minutes (minutes)" })).toBeTruthy();
  // link, in the second tab
  fireEvent.click(view.getByRole("tab", { name: "Report" }));
  expect(
    view.getByRole("link", { name: /The whole report/ }).getAttribute("href"),
  ).toBe("https://example.com/reports/42");
});

test("a text is drawn as written, markup and all", () => {
  render(
    <View
      view={viewOf({ type: "text", text: "<b>bold</b> **too**" })}
      state={READY}
    />,
  );
  expect(screen.getByText("<b>bold</b> **too**")).toBeTruthy();
  expect(document.querySelector("b")).toBeNull();
});

test("a component the set lacks is one line that names it, and the rest is drawn", () => {
  render(<View view={checked(unknown)} state={READY} />);
  expect(
    [...document.querySelectorAll(".ofs-text")].map((text) => text.textContent),
  ).toEqual([
    "This is drawn.",
    "This control room has no component “heatmap”.",
    "So is this.",
  ]);
});

const STATES: readonly ViewState[] = [
  READY,
  { kind: "loading" },
  { kind: "empty" },
  { kind: "stale", lastGood: new Date("2026-12-22T14:05:00Z") },
  { kind: "unavailable" },
  { kind: "error", message: "The data could not be read." },
];

test.each(STATES)(
  "a view with an empty body draws nothing ($kind)",
  (state) => {
    for (const body of [
      [],
      [{ type: "section", title: "None", children: [] }],
    ]) {
      const view: ViewData = {
        ...viewOf(...body),
        summary: { status: { tone: "good", word: "Passed" } },
      };
      const { container } = render(
        <>
          <View view={view} state={state} />
          <ViewSummary view={view} state={state} />
        </>,
      );
      expect(container.childNodes.length).toBe(0);
    }
  },
);

test.each([
  ["loading", "Loading Quality assurance", "Loading"],
  ["empty", "This view is empty", "Empty"],
  ["stale", "Stale", "Stale"],
  ["unavailable", "Unavailable", "Unavailable"],
  ["error", "Error", "Error"],
])("%s is drawn with its word, whole and small", (kind, whole, small) => {
  const state = STATES.find((one) => one.kind === kind) ?? READY;
  const view = checked(quality);
  const { rerender } = render(<View view={view} state={state} />);
  // The view keeps its name and its mark.
  expect(
    screen.getByRole("heading", { name: "Quality assurance" }),
  ).toBeTruthy();
  expect(screen.getByText("example.qa")).toBeTruthy();
  expect(screen.getByText(whole)).toBeTruthy();
  // Its data is there while it is stale, holds the room while it loads, and is gone otherwise.
  const shown = document.querySelector(".ofs-pairs");
  expect(shown !== null).toBe(kind === "stale" || kind === "loading");
  expect(shown?.closest("[inert]") != null).toBe(kind === "loading");
  if (kind === "error")
    expect(screen.getByText("The data could not be read.")).toBeTruthy();
  const isStale = kind === "stale";
  expect(timesShown().includes("2026-12-22T14:05:00.000Z")).toBe(isStale);

  rerender(<ViewSummary view={view} state={state} />);
  expect(screen.getByText(small)).toBeTruthy();
  expect(screen.queryByText("QA accepted") !== null).toBe(isStale);
  expect(timesShown()).toEqual(isStale ? ["2026-12-22T14:05:00.000Z"] : []);
});

test("the summary is the status, the statistics and the plugin's mark", () => {
  const { container, rerender } = render(
    <ViewSummary view={checked(quality)} state={READY} />,
  );
  expect(
    [...(container.firstElementChild?.children ?? [])].map(
      (part) => part.textContent,
    ),
  ).toEqual(["QA accepted", "Returns: 2", "Cycles: 3", "From example.qa"]);
  rerender(<ViewSummary view={checked(productivity)} state={READY} />);
  expect(container.childElementCount).toBe(0);
});

test("a choice narrows the table and the chart of the view, and All gives them back", () => {
  render(<View view={checked(productivity)} state={READY} />);
  const all = "Shipped: 11 to 41, last 11. Abandoned: 1 to 3, last 1.";
  expect(rowsOf("Pull requests by repository")).toEqual(["web", "api", "docs"]);
  expect(summaryOfChart()).toBe(all);
  fireEvent.click(screen.getByRole("radio", { name: "api" }));
  expect(rowsOf("Pull requests by repository")).toEqual(["api"]);
  expect(summaryOfChart()).toBe(
    "Shipped: 32 to 32, last 32. Abandoned: 3 to 3, last 3.",
  );
  fireEvent.click(screen.getByRole("radio", { name: "All" }));
  expect(rowsOf("Pull requests by repository")).toEqual(["web", "api", "docs"]);
  expect(summaryOfChart()).toBe(all);
});

test("a range narrows them too, and what it leaves none of says so", () => {
  render(<View view={checked(every)} state={READY} />);
  const from = screen.getByRole("textbox", { name: "from" });
  fireEvent.change(from, { target: { value: "10" } });
  expect(rowsOf("Suites")).toEqual(["browser"]);
  expect(summaryOfChart()).toContain("19 minutes to 19 minutes");
  fireEvent.change(from, { target: { value: "20" } });
  expect(screen.getAllByText("Nothing is left by the filters")).toHaveLength(2);
});

test("what was chosen is kept when the data changes, and not used when its option is gone", () => {
  const { rerender } = render(
    <View view={checked(productivity)} state={READY} />,
  );
  fireEvent.click(screen.getByRole("radio", { name: "api" }));
  rerender(<View view={checked(productivity)} state={{ kind: "loading" }} />);
  rerender(<View view={checked(productivity)} state={READY} />);
  expect(rowsOf("Pull requests by repository")).toEqual(["api"]);
  const renamed: unknown = JSON.parse(
    JSON.stringify(productivity).replace(
      '"id":"api","label":"api"',
      '"id":"cli","label":"cli"',
    ),
  );
  rerender(<View view={checked(renamed)} state={READY} />);
  expect(rowsOf("Pull requests by repository")).toHaveLength(3);
});

test("the tab, the sort, the page and a half-typed range outlast loading and stale", () => {
  const view = viewOf(
    {
      type: "tabs",
      label: "Parts",
      items: ["One", "Two"].map((label) => ({
        label,
        children: [{ type: "text", text: `Text ${label}` }],
      })),
    },
    { type: "filter", label: "Size", field: "a", by: { kind: "range" } },
    {
      type: "table",
      label: "Long",
      columns: [{ id: "a", label: "A", type: "number" }],
      rows: Array.from({ length: 11 }, (_, place) => ({
        id: `r-${place}`,
        cells: { a: { type: "number", value: place } },
      })),
    },
  );
  const { rerender } = render(<View view={view} state={READY} />);
  fireEvent.click(screen.getByRole("tab", { name: "Two" }));
  // Ascending, then descending: the lowest is alone on the second page.
  fireEvent.click(screen.getByRole("button", { name: "A" }));
  fireEvent.click(screen.getByRole("button", { name: "A" }));
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  fireEvent.change(screen.getByRole("textbox", { name: "from" }), {
    target: { value: "1-" },
  });
  const stale: ViewState = { kind: "stale", lastGood: new Date(0) };
  const states: ViewState[] = [stale, { kind: "loading" }, READY, stale];
  for (const state of states) {
    rerender(<View view={view} state={state} />);
    // While it loads the body holds its place and is not read.
    const hidden = state.kind === "loading";
    const tab = screen.getByRole("tab", { name: "Two", hidden });
    expect(tab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Text Two")).toBeTruthy();
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
    expect(textOf("tbody td")).toBe("0");
    expect(textOf(".ofs-table-said")).toContain("sorted by A, descending");
    const from = screen.getByRole("textbox", { name: "from", hidden });
    expect(from).toHaveProperty("value", "1-");
  }
});

test("sections and timelines with one title have landmark names of their own", () => {
  const sections = ["Runs", "runs", "Test view"].map((title) => ({
    type: "section",
    title,
    children: [{ type: "timeline", label: "Runs", rows: [] }],
  }));
  const view = viewOf(...sections);
  render(<View view={view} state={READY} within="here" />);
  expect(
    screen
      .getAllByRole("region")
      .map((part) => part.getAttribute("aria-label")),
  ).toEqual([
    "Test view, here",
    "Runs, here",
    "Runs (2), here",
    "runs (3), here",
    "Runs (4), here",
    "Test view (2), here",
    "Runs (5), here",
  ]);
  // What is read on the page is the title as given.
  expect(
    screen.getAllByRole("heading").map((heading) => heading.textContent),
  ).toEqual(["Test view", "Runs", "runs", "Test view"]);
});

test("a filter compares each type of value, and leaves a table without its column", () => {
  const cells = {
    link: { type: "link", text: "a", to: { kind: "inside", path: "/" } },
    status: { type: "status", tone: "good", word: "a" },
    number: { type: "number", value: 5 },
    time: { type: "time", at: "2026-12-22T14:05:00Z" },
  };
  const ids = { link: "a", status: "a", number: "5", time: cells.time.at };
  const columns = Object.keys(cells).map((id) => ({ id, label: id, type: id }));
  const parts = Object.entries(ids).map(([field, id]) => ({
    type: "filter",
    label: field,
    field,
    by: { kind: "choice", options: [{ id, label: `${field} it is` }] },
  }));
  const other = [{ id: "other", label: "Other", type: "text" }];
  render(
    <View
      view={viewOf(
        ...parts,
        {
          type: "table",
          label: "Mine",
          columns,
          rows: [
            { id: "1", cells },
            { id: "2", cells: {} },
          ],
        },
        {
          type: "table",
          label: "Other",
          columns: other,
          rows: [
            { id: "1", cells: { other: { type: "text", text: "stays" } } },
          ],
        },
      )}
      state={READY}
    />,
  );
  expect(rowsOf("Mine")).toHaveLength(2);
  for (const field of Object.keys(ids)) {
    const filter = within(screen.getByRole("group", { name: field }));
    fireEvent.click(filter.getByRole("radio", { name: `${field} it is` }));
    expect(rowsOf("Mine")).toHaveLength(1);
    fireEvent.click(filter.getByRole("radio", { name: "All" }));
    expect(rowsOf("Mine")).toHaveLength(2);
  }
  expect(rowsOf("Other")).toEqual(["stays"]);
});

test("a distribution is drawn, and a long table is paged", () => {
  const rows = Array.from({ length: 11 }, (_, place) => ({
    id: `r-${place}`,
    cells: { a: { type: "number", value: place } },
  }));
  render(
    <View
      view={viewOf(
        {
          type: "chart",
          title: "Time",
          axis: "Minutes",
          data: {
            kind: "distribution",
            counted: "Tasks",
            bins: [{ from: 0, to: 5, count: 7 }],
          },
        },
        {
          type: "table",
          label: "Long",
          columns: [{ id: "a", label: "A", type: "number" }],
          rows,
        },
      )}
      state={READY}
    />,
  );
  expect(summaryOfChart()).toBe("Tasks: 7 to 7, last 7.");
  expect(screen.getByText("Page 1 of 2")).toBeTruthy();
});

test("a refused view is only its refusal, with the first problems written out", () => {
  const problems = Array.from({ length: 7 }, (_, place) => ({
    path: `body[${place}]`,
    message: "is wrong",
  }));
  render(<ViewRefused name="bad.view.json" problems={problems} />);
  const said = screen.getByRole("alert").textContent;
  expect(said).toContain("bad.view.json is refused");
  expect(said).toContain("body[4]: is wrong; and 2 more");
});

test("the Views page draws every file in every state, and one over a limit as its refusal", () => {
  render(<Workbench openStorage={() => window.localStorage} section="views" />);
  for (const { kind } of STATES) {
    const name = `task-quality.view.json, ${kind}`;
    const drawn = within(screen.getByRole("group", { name }));
    expect(
      drawn.getByRole("region", { name: `Quality assurance, ${kind}` }),
    ).toBeTruthy();
    // Its summary and its panel, each marked.
    expect(drawn.getAllByText("example.qa").length).toBe(2);
  }
  const names = SECTIONS.find(({ id }) => id === "views")?.states.map(
    ({ name }) => name,
  );
  expect(names).toHaveLength(4 * STATES.length + 6);
  const refused = screen.getByRole("group", { name: "over-rows.view.json" });
  expect(refused.textContent).toContain(
    "body[0].rows: over the limit of 200 rows in a table: 201 found",
  );
  expect(within(refused).queryByRole("table")).toBeNull();
});
