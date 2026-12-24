/** What the chart by day says and where its line breaks; its look: `test/browser/next/`. */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import {
  type ChartDay,
  DayChart,
  linePath,
  neededTicks,
  ticksIn,
} from "./day-chart.tsx";

afterEach(cleanup);

const DAYS: readonly ChartDay[] = [
  { name: "Fri", tick: "Fri", tasks: 2, share: 0.5, needed: 1 },
  { name: "Sat", tick: "Sat", tasks: 0, share: 0.5, needed: 0 },
  { name: "Sun", tick: "Sun", tasks: 1, share: 1, needed: 2 },
];

const said = () => screen.getByRole("status").textContent;

test("the scale of the bars goes in even steps, to 6 at the least and past the largest", () => {
  expect(neededTicks(0)).toEqual([6, 4, 2, 0]);
  expect(neededTicks(6)).toEqual([6, 4, 2, 0]);
  expect(neededTicks(7)).toEqual([8, 6, 4, 2, 0]);
  expect(neededTicks(11)).toEqual([15, 10, 5, 0]);
  expect(neededTicks(47)).toEqual([50, 40, 30, 20, 10, 0]);
  expect(neededTicks(240)).toEqual([250, 200, 150, 100, 50, 0]);
});

test("a day without a share breaks the line, and a day alone is a point of its own", () => {
  expect(linePath([1, 0.5, null, 0])).toBe(
    "M12.500 0.000h0L37.500 50.000h0M87.500 100.000h0",
  );
  expect(linePath([null, null])).toBe("");
});

test("the words under the days are left out where they would meet the one before", () => {
  const ticks = ["Fri Jan 9", "Sat Jan 10", undefined, "Mon Jan 12"];
  expect(ticksIn(ticks, null)).toEqual(ticks);
  expect(ticksIn(ticks, 800)).toEqual(ticks);
  expect(ticksIn(ticks, 140)).toEqual([
    "Fri Jan 9",
    undefined,
    undefined,
    "Mon Jan 12",
  ]);
});

test("the table has every day, and a day without a task has no share", () => {
  render(<DayChart title="By day" days={DAYS} />);
  const rows = within(screen.getByRole("table")).getAllByRole("row");
  expect(
    rows.slice(1).map((row) => [...row.children].map((c) => c.textContent)),
  ).toEqual([
    ["Fri", "50%", "1", "2"],
    ["Sat", "–", "0", "0"],
    ["Sun", "100%", "2", "1"],
  ]);
});

test("the arrow keys step through the days and stop at the ends; leaving takes the numbers away", () => {
  render(<DayChart title="By day" days={DAYS} />);
  const field = screen.getByRole("group", { name: /^By day/ });
  const press = (key: string) => fireEvent.keyDown(field, { key });
  press("Enter");
  expect(said()).toBe("");
  press("ArrowLeft");
  expect(said()).toBe(
    "Sun: 100% done autonomously, 7-day average. Needed you 2× · 1 task ended",
  );
  press("ArrowRight");
  expect(said()).toContain("Sun");
  press("ArrowLeft");
  expect(said()).toBe("Sat: No tasks ended. Not counted as 0%.");
  press("ArrowLeft");
  expect(said()).toContain("Needed you 1× · 2 tasks ended");
  fireEvent.blur(field);
  expect(said()).toBe("");
});

test("the pointer names the day it is over", () => {
  render(<DayChart title="By day" days={DAYS} />);
  const field = screen.getByRole("group", { name: /^By day/ });
  field.getBoundingClientRect = () => new DOMRect(0, 0, 300, 100);
  fireEvent.pointerMove(field, { clientX: 299 });
  expect(screen.getByRole("status").textContent).toContain("Sun:");
  fireEvent.pointerMove(field, { clientX: 10 });
  expect(screen.getByRole("status").textContent).toContain("Fri:");
  fireEvent.pointerLeave(field);
  expect(screen.getByRole("status").textContent).toBe("");
});

test("compared, each day has the share of the period before beside it", () => {
  render(
    <DayChart
      title="By day"
      days={DAYS.map((day) => Object.assign({ before: 0.25 }, day))}
      beforeName="Previous 3 days"
      at={0}
    />,
  );
  expect(screen.getByRole("status").textContent).toContain(
    "Previous 3 days: 25%",
  );
  expect(
    screen.getByRole("columnheader", { name: "Previous 3 days" }),
  ).toBeDefined();
});

test("the days the factory changed are drawn as not built", () => {
  render(<DayChart title="By day" days={DAYS} />);
  const legend = screen.getByRole("button", {
    name: /A change to the factory/,
  });
  expect(legend.getAttribute("aria-disabled")).toBe("true");
});

test("a day between two without a share is a dot, and one beside another is not", () => {
  const { container } = render(<DayChart title="By day" days={DAYS} />);
  const dots = container.querySelector('[data-line="alone"]');
  expect(dots?.getAttribute("d")).toBe("M16.667 50.000h0M83.333 0.000h0");
});
