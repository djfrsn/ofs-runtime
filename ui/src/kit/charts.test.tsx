import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { BarChart, PointChart, StackChart } from "./charts.tsx";

test("a bar chart is named as a picture of its table, writes each value, and never draws a missing one", () => {
  const { container } = render(
    <BarChart
      title="Stage visits above one"
      data-chart="visits"
      data={[
        { key: "plan", label: "plan", value: 3 },
        { key: "review", label: "review <b>", value: null },
      ]}
    />,
  );
  const chart = screen.getByRole("img", {
    name: "Stage visits above one: a chart of the table that follows it",
  });
  expect(chart.getAttribute("data-slot")).toBe("chart");
  expect(
    container
      .querySelector('[data-slot="chart-figure"]')
      ?.getAttribute("data-chart"),
  ).toBe("visits");
  const rows = container.querySelectorAll('[data-slot="chart-row"]');
  expect(rows).toHaveLength(1);
  expect(rows[0]?.getAttribute("data-row")).toBe("plan");
  expect(
    container.querySelector('[data-slot="chart-value"]')?.textContent,
  ).toBe("3");
  expect(container.querySelector("b")).toBeNull();
  expect(screen.getByText("Not drawn, not reported: review <b>")).toBeTruthy();
  expect(container.querySelector('[data-slot="chart-legend"]')).toBeNull();
});

test("a stack chart tells its series apart by fill and names them in a legend", () => {
  const { container } = render(
    <StackChart
      title="Finished tasks by adapter"
      tableNote="a chart of the table beside it"
      series={[
        { name: "completed" },
        { name: "failed" },
        { name: "cancelled" },
      ]}
      data={[{ key: "codex", label: "codex", parts: [2, 1, 1] }]}
    />,
  );
  expect(
    screen.getByRole("img", {
      name: "Finished tasks by adapter: a chart of the table beside it",
    }),
  ).toBeTruthy();
  const legend = container.querySelector('[data-slot="chart-legend"]');
  expect(legend?.textContent).toBe("completedfailedcancelled");
  const bars = [
    ...container.querySelectorAll(
      '[data-slot="chart-row"] [data-slot="chart-bar"]',
    ),
  ];
  expect(bars.map((bar) => bar.getAttribute("data-series"))).toEqual([
    "0",
    "1",
    "2",
  ]);
  expect(bars[1]?.getAttribute("fill")).toMatch(/^url\(#chart-hatch-/);
  expect(bars[0]?.getAttribute("fill")).toBeNull();
  expect(bars[1]?.querySelector("title")?.textContent).toBe("codex: 1 failed");
});

test("a point chart names each point, marks series by outline, and lists the points it could not draw", () => {
  const { container } = render(
    <PointChart
      title="Cost against pass rate"
      xName="Cost (USD)"
      yName="Pass rate"
      axes={{
        xTick: (v) => `$${v.toFixed(2)}`,
        yTick: (v) => `${Math.round(v * 100)}%`,
        yMax: 1,
      }}
      series={[{ name: "baseline" }, { name: "candidate" }, { name: "third" }]}
      data={[
        { key: "a", label: "opus", x: 0.04, y: 1 },
        { key: "b", label: "haiku", x: 0.01, y: 0.5, series: 1 },
        { key: "c", label: "sonnet", x: 0.02, y: 0.7, series: 2 },
        { key: "d", label: "local", x: null, y: 0.9 },
      ]}
    />,
  );
  const points = [...container.querySelectorAll('[data-slot="chart-point"]')];
  expect(points.map((p) => p.getAttribute("data-point"))).toEqual([
    "a",
    "b",
    "c",
  ]);
  expect(
    points.map((p) => p.querySelector('[data-slot="chart-mark"]')?.tagName),
  ).toEqual(["circle", "rect", "path"]);
  expect(points[1]?.textContent).toBe("haiku");
  expect(screen.getByText("Not drawn, not reported: local")).toBeTruthy();
  expect(screen.getByText("Cost (USD)")).toBeTruthy();
  expect(
    container.querySelectorAll(
      '[data-slot="chart-swatch"] [data-slot="chart-mark"]',
    ),
  ).toHaveLength(3);
});

test("a point chart of one kind has no legend", () => {
  const { container } = render(
    <PointChart
      title="Points"
      xName="x"
      yName="y"
      axes={{ xTick: String, yTick: String }}
      data={[{ key: "a", label: "a", x: 1, y: 1 }]}
    />,
  );
  expect(container.querySelector('[data-slot="chart-legend"]')).toBeNull();
  expect(container.querySelector('[data-slot="chart-missing"]')).toBeNull();
});
