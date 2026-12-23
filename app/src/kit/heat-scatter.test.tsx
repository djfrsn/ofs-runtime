/** What a heatmap, a scatter and a stat with words say; how they are drawn is a browser's test. */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { HeatLegend, Heatmap, scoreStepOf, stepOf } from "./heatmap.tsx";
import { Scatter, stepOf as acrossOf, upOf } from "./scatter.tsx";
import { Stat } from "./stat.tsx";

afterEach(cleanup);

test("the ramp has five even steps, and the whole is in the last", () => {
  expect([0, 0.19, 0.2, 0.5, 0.79, 0.8, 1].map(stepOf)).toEqual([
    1, 1, 2, 3, 4, 5, 5,
  ]);
  expect(stepOf(-1)).toBe(1);
  expect(stepOf(2)).toBe(5);
});

test("a heatmap is a table: each cell has its number, and a missing one is no zero", () => {
  render(
    <Heatmap
      title="Trials passed"
      axis="Task"
      columns={["careful", "fast"]}
      rows={[
        { label: "export", values: [1, 0] },
        { label: "palette", values: [0.666, null] },
      ]}
    />,
  );
  const table = screen.getByRole("table", { name: "Trials passed" });
  const rows = within(table)
    .getAllByRole("row")
    .map((row) => row.textContent);
  expect(rows).toEqual([
    "Taskcarefulfast",
    "export100%0%",
    "palette67%–not recorded",
  ]);
  const cells = within(table).getAllByRole("cell");
  expect(cells.map((cell) => cell.getAttribute("data-step"))).toEqual([
    "5",
    "1",
    "4",
    null,
  ]);
  expect(within(table).getAllByRole("rowheader")).toHaveLength(2);
});

test("a heatmap with no row says why, and one that loads is busy", () => {
  const { rerender, container } = render(
    <Heatmap title="Trials" axis="Task" columns={[]} rows={[]} empty="None" />,
  );
  expect(container.textContent).toContain("None");
  rerender(
    <Heatmap
      title="Trials"
      axis="Task"
      columns={["a"]}
      rows={[{ label: "t", values: [1] }]}
      state={{ kind: "loading" }}
    />,
  );
  expect(container.firstElementChild?.getAttribute("aria-busy")).toBe("true");
  expect(screen.queryByRole("cell")).toBeNull();
});

test("a score has the steps of the legend, and a cell with a late trial its mark", () => {
  expect([0, 0.49, 0.5, 0.7, 0.85, 0.95, 1].map(scoreStepOf)).toEqual([
    1, 1, 2, 3, 4, 5, 5,
  ]);
  render(
    <>
      <Heatmap
        title="Task correctness"
        axis="Task"
        as="decimal"
        columns={["careful", "fast"]}
        rows={[{ label: "export", values: [1, 0.5], marked: [false, true] }]}
      />
      <HeatLegend note="At least one trial ran into its time limit." />
    </>,
  );
  const cells = screen.getAllByRole("cell");
  expect(cells.map((cell) => cell.getAttribute("data-step"))).toEqual([
    "5",
    "2",
  ]);
  expect(cells[0]?.textContent).toBe("1.00");
  expect(cells[1]?.textContent).toContain("0.50*");
  expect(
    screen.getByText(/At least one trial ran into its time limit/),
  ).toBeTruthy();
  for (const step of ["< 0.50", "0.50", "0.70", "0.85", "0.95+"])
    expect(screen.getAllByText(step).length).toBeGreaterThan(0);
});

test("across goes in four steps to a little past the most; up from under the least to the top", () => {
  expect([0, 0.31, 2.4, 41.2].map(acrossOf)).toEqual([0.25, 0.09, 0.7, 20]);
  expect(upOf(0.68, 1)).toEqual([1, 0.9, 0.8, 0.7, 0.6]);
  expect(upOf(0.33, 1)).toEqual([1, 0.75, 0.5, 0.25]);
  expect(upOf(0, 1)).toEqual([1, 0.75, 0.5, 0.25, 0]);
});

const AXES = {
  x: { label: "Cost", write: (usd: number) => `USD ${usd.toFixed(2)}` },
  y: { label: "Pass rate", write: (rate: number) => rate.toFixed(2) },
  top: 1,
};

test("a scatter names each point beside it and gives them all as a table that is not drawn", () => {
  const { container } = render(
    <Scatter
      title="Pass rate against cost"
      named="Configuration"
      {...AXES}
      points={[
        { label: "careful", x: 3.72, y: 0.92 },
        { label: "fast", x: 1.44, y: 0.33 },
      ]}
    />,
  );
  expect(container.textContent).toContain("careful");
  expect(container.textContent).toContain("0.92 · USD 3.72");
  const table = screen.getByRole("table", {
    name: "Pass rate against cost: the numbers",
  });
  expect(table.parentElement?.classList.contains("kit-spoken")).toBe(true);
  expect(
    within(table)
      .getAllByRole("row")
      .map((row) => row.textContent),
  ).toEqual([
    "ConfigurationPass rateCost",
    "careful0.92USD 3.72",
    "fast0.33USD 1.44",
  ]);
});

test("a scatter draws six at most and says how many it left to the table", () => {
  const points = Array.from({ length: 8 }, (_, at) => ({
    label: `c${at}`,
    x: at,
    y: at / 10,
  }));
  const { container } = render(
    <Scatter title="Eight" named="Configuration" {...AXES} points={points} />,
  );
  expect(container.querySelectorAll(".ofs-scatter-point")).toHaveLength(6);
  expect(container.textContent).toContain("2 more, not drawn");
  expect(
    within(
      screen.getByRole("table", { name: "Eight: the numbers" }),
    ).getAllByRole("row"),
  ).toHaveLength(9);
});

test("a scatter with no point says why", () => {
  const { container } = render(
    <Scatter
      title="None"
      named="Thing"
      {...AXES}
      points={[]}
      empty="No cost"
    />,
  );
  expect(container.textContent).toContain("No cost");
  expect(container.querySelector("svg")).toBeNull();
});

test("a stat can hold a name in place of a number, and a note under it", () => {
  render(
    <Stat
      label="Lowest scorer"
      value={null}
      name="pr-quality"
      note="78% pass rate"
    />,
  );
  const stat = screen.getByRole("group", { name: "Lowest scorer" });
  expect(stat.textContent).toBe("Lowest scorerpr-quality78% pass rate");
  expect(stat.querySelector(".ofs-stat-name")?.getAttribute("title")).toBe(
    "pr-quality",
  );
});

test("a stat that nothing counts yet is off and says so", () => {
  render(<Stat label="Scorer cost" value={null} notBuilt note="Not counted" />);
  const stat = screen.getByRole("group", { name: "Scorer cost" });
  expect(stat.getAttribute("aria-disabled")).toBe("true");
  expect(stat.getAttribute("title")).toBe("Not built yet");
  expect(stat.textContent).toBe("Scorer cost–not built yetNot counted");
});
