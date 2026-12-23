/** What a heatmap, a scatter and a stat with words say; how they are drawn is a browser's test. */
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { Heatmap, stepOf } from "./heatmap.tsx";
import { endOf, Scatter } from "./scatter.tsx";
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
      state={{ kind: "loading", label: "Loading the trials" }}
    />,
  );
  expect(container.firstElementChild?.getAttribute("aria-busy")).toBe("true");
  expect(screen.queryByRole("cell")).toBeNull();
});

test("an axis ends at a round number at or over the most", () => {
  expect([0, 0.7, 1, 1.2, 3.72, 7, 42, 100].map(endOf)).toEqual([
    1, 1, 1, 2, 5, 10, 50, 100,
  ]);
});

const AXES = {
  x: { label: "Cost", unit: "USD" },
  y: { label: "Pass rate", unit: "%", most: 100 },
};

test("a scatter says each point in a sentence and gives them as a table", () => {
  render(
    <Scatter
      title="Pass rate against cost"
      named="Configuration"
      {...AXES}
      points={[
        { label: "careful", x: 3.72, y: 92 },
        { label: "fast", x: 1.44, y: 33 },
      ]}
      firstOpen
    />,
  );
  expect(
    screen.getByText(
      "careful: pass rate 92%, cost 3.72 USD. fast: pass rate 33%, cost 1.44 USD.",
    ),
  ).toBeTruthy();
  const table = screen.getByRole("table", {
    name: "Pass rate against cost: the numbers",
  });
  expect(within(table).getAllByRole("row")).toHaveLength(3);
});

test("a scatter draws five at most and says how many it left to the table", () => {
  const points = Array.from({ length: 7 }, (_, at) => ({
    label: `c${at}`,
    x: at,
    y: at * 10,
  }));
  const { container } = render(
    <Scatter title="Seven" named="Configuration" {...AXES} points={points} />,
  );
  expect(
    container.querySelectorAll(".ofs-scatter-field .ofs-scatter-point"),
  ).toHaveLength(5);
  expect(container.textContent).toContain("2 more, not drawn: see the table");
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
