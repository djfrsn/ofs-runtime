/** What a chart says and gives as a table; that it is drawn, and its shapes, is a browser's test. */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import type { ChartData } from "./chart-data.ts";
import { fillOf, Legend, MOST_SERIES, Patterns } from "./chart-marks.tsx";
import { Chart } from "./chart.tsx";
import { type DataState, READY } from "./data-state.tsx";

const DATA: ChartData = {
  kind: "bars",
  categories: ["Mon", "Tue"],
  series: [
    { label: "Finished", values: [4, 6] },
    { label: "Sent back", values: [null, 1] },
  ],
};

test("a sentence and a table say the numbers, and a missing one is not a zero", () => {
  render(<Chart title="Runs" axis="Day" unit="runs" data={DATA} />);
  expect(
    screen.getByText(
      "Finished: 4 runs to 6 runs, last 6 runs. Sent back: 1 runs to 1 runs, last 1 runs, 1 not recorded.",
    ),
  ).toBeTruthy();
  fireEvent.click(screen.getByText("The numbers as a table"));
  const table = screen.getByRole("table", { name: "Runs: the numbers" });
  const rows = within(table)
    .getAllByRole("row")
    .map((row) => row.textContent);
  expect(rows).toEqual([
    "DayFinishedSent back",
    "Mon4 runs–not recorded",
    "Tue6 runs1 runs",
  ]);
});

test("a distribution counts its values by range", () => {
  render(
    <Chart
      title="Time"
      axis="Minutes"
      data={{
        kind: "distribution",
        counted: "Tasks",
        bins: [
          { from: 0, to: 10, count: 3 },
          { from: 10, to: 20, count: 9 },
        ],
      }}
    />,
  );
  expect(screen.getByText("Tasks: 3 to 9, last 9.")).toBeTruthy();
  expect(screen.getByText("10 to 20")).toBeTruthy();
});

test("a series more than there are colours is not drawn alike, and the chart says so", () => {
  const series = Array.from({ length: MOST_SERIES + 1 }, (_, index) => ({
    label: `Series ${index + 1}`,
    values: [index],
  }));
  const drawn = (state: DataState) => (
    <Chart
      title="Runs"
      axis="Day"
      data={{ kind: "line", categories: ["Mon"], series }}
      state={state}
    />
  );
  const { container, rerender } = render(drawn(READY));
  const swatches = () => container.querySelectorAll(".ofs-chart-swatch");
  expect(swatches()).toHaveLength(MOST_SERIES);
  expect(screen.getByText("1 more, not drawn: see the table")).toBeTruthy();
  expect(screen.getByRole("columnheader", { name: "Series 6" })).toBeTruthy();
  // Without a table nobody is sent to one.
  for (const state of [
    { kind: "loading" },
    { kind: "error", message: "No store" },
  ] as const) {
    rerender(drawn(state));
    expect(swatches()).toHaveLength(MOST_SERIES);
    expect(screen.queryByText(/see the table/)).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  }
});

test("each series has a pattern of its own, which the legend uses too", () => {
  const { container } = render(
    <>
      <Patterns chart="c" count={5} />
      <Legend chart="c" labels={["a", "b", "c", "d", "e"]} line={false} table />
    </>,
  );
  const patterns = [...container.querySelectorAll("pattern")];
  const looks = patterns.map(
    (pattern) =>
      `${pattern.lastElementChild?.getAttribute("d")} ${pattern.getAttribute("patternTransform")}`,
  );
  expect(new Set(looks).size).toBe(5);
  expect(
    [...container.querySelectorAll("rect")].map((r) => r.getAttribute("fill")),
  ).toEqual(patterns.map((_, index) => fillOf("c", index)));
});

test("the table is closed until it is asked for, or open from the start", () => {
  const drawn = (firstOpen: boolean) => (
    <Chart title="Runs" axis="Day" data={DATA} firstOpen={firstOpen} />
  );
  const { unmount } = render(drawn(false));
  expect(document.querySelector("details")?.open).toBe(false);
  unmount();
  render(drawn(true));
  expect(document.querySelector("details")?.open).toBe(true);
});

const chart = (data: ChartData, state: DataState = READY) => (
  <Chart title="Runs" axis="Day" data={data} state={state} empty="No runs" />
);

test("loading, empty and failed charts say so in the chart's place", () => {
  const { rerender } = render(chart(DATA, { kind: "loading" }));
  expect(screen.getByRole("figure").getAttribute("aria-busy")).toBe("true");
  expect(screen.getByText("Loading")).toBeTruthy();
  rerender(chart({ ...DATA, categories: [] }));
  expect(screen.getByText("No runs")).toBeTruthy();
  rerender(chart(DATA, { kind: "error", message: "No store" }));
  expect(screen.getByText("No store")).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});
