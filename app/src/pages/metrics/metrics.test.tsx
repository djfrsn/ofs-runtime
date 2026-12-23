/** What the Metrics page says, in the frame over its made-up server; its look: `test/browser/next/`. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NUMBER_DEFINITIONS } from "../../../../src/numbers/report.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { measuresOf, TABS } from "./measures.ts";
import { METRICS_BENCH } from "./metrics.bench.ts";
import { tasksPlace } from "./parts.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`metrics/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./metrics.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main").textContent;
const stat = (name: string) => screen.getByRole("group", { name });
const table = (name: string) => screen.getByRole("table", { name });
const cells = (name: string) =>
  within(table(name))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));

const STATES = [
  ["ninety-days", "39up from 30 in the 90 days before39 tasks"],
  ["by-model", "Tasks by model, by how they ended"],
  ["all-time", "Every task that has finished: the first on"],
  ["one-task", "1up from 0 in the 90 days before1 task"],
  ["none-today", "No task finished in this range: today."],
  ["none-in-range", "No task finished in this range: last 90 days."],
  ["none-ever", "No task of this factory has finished yet."],
  ["unreadable", "its state was written by a newer version of the runtime"],
  ["long-names", "implementation-checkpoint-implementation-checkpoint-"],
  ["fields-absent", "Tasks that finished from 2025-10-18 to 2026-01-15.Live"],
  ["loading", "Loading the numbers"],
  ["unavailable", "The control room's server does not answer"],
] as const;

test.each(STATES)(
  "the state %s says %j, and React reports nothing",
  async (state, words) => {
    const reported = vi.spyOn(console, "error").mockReturnValue();
    await open(state);
    await pass(3000);
    expect(main()).toContain(words);
    expect(reported.mock.calls).toEqual([]);
    reported.mockRestore();
  },
);

test("no state of the workbench is missing from the test above", () => {
  expect(STATES.map(([state]) => state)).toEqual([...METRICS_BENCH.keys()]);
});

test("a number has the value before beside it, what it means, and a link to its tasks", async () => {
  await open("ninety-days");
  const failed = stat("Failed");
  expect(failed.textContent).toBe(
    "FailedWhat Failed means6down from 8 in the 90 days before6 tasks",
  );
  const link = within(failed).getByRole("link", { name: "6 tasks" });
  expect(link.getAttribute("href")).toBe(
    `/storefront-00000001/tasks?ids=${encodeURIComponent("t-040,t-041,t-042,t-043,t-044,t-045")}`,
  );
  expect(stat("Cancelled").textContent).toContain(
    "as before: 3 in the 90 days before",
  );
  expect(stat("Time to completion, median").textContent).toContain(
    "14 min 20 sdown from 17 min in the 90 days before",
  );
});

test("a table has each measure with its value, its mean, the value before and its tasks", async () => {
  await open("ninety-days");
  expect(cells("Interventions").slice(0, 2)).toEqual([
    ["Kind", "Count", "For each task", "Before", "Tasks"],
    ["Gate answers", "61", "1.27", "52", "39 tasks"],
  ]);
  // A check that failed in no task of the period before was counted there, and came to none.
  expect(cells("Permission denials")).toEqual([
    ["Request", "Count", "Before", "Tasks"],
    ["git push", "4", "6", "3 tasks"],
    ["curl", "2", "0", "2 tasks"],
    ["Write outside the workspace", "1", "0", "1 task"],
  ]);
  expect(main()).toContain("git push2 requests as they were asked");
  expect(cells("Cost of the completed tasks")[1]).toEqual([
    "Sum",
    "18.33 USD",
    "14.1 USD",
    "39 tasks",
  ]);
});

test("all time has nothing before it: no line under a number and no column", async () => {
  await open("all-time");
  expect(stat("Completed").textContent).toBe(
    "CompletedWhat Completed means3939 tasks",
  );
  expect(cells("Rework by stage")[0]).toEqual(["Stage", "Count", "Tasks"]);
});

test("a number with no task behind it is no link, and none was recorded is not a zero", async () => {
  await open("one-task");
  const failed = stat("Failed");
  expect(failed.textContent).toContain("0 tasks");
  expect(within(failed).queryByRole("link")).toBeNull();
  expect(cells("Rework by stage")[1]).toEqual([
    "No stage was entered more than once.",
  ]);
  // No task completed in the period before, so it has no median, which is not 0.
  expect(stat("Time to completion, median").textContent).toContain(
    "not recorded in the 90 days before",
  );
  expect(tasksPlace("docs", [])).toBeUndefined();
});

test("a set of tasks too large for an address has no link", () => {
  const ids = (count: number) =>
    Array.from({ length: count }, (_, at) => `t-${at + 100000}`);
  expect(tasksPlace("docs", ids(3))).toEqual({
    kind: "inside",
    path: "/docs/tasks?ids=t-100000%2Ct-100001%2Ct-100002",
  });
  expect(tasksPlace("docs", ids(2000))).toBeUndefined();
});

test("Efficiency is a tab that is not built: off, and it says so", async () => {
  await open("ninety-days");
  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    "Reliability",
    "Efficiency",
  ]);
  expect(tabs[0]?.getAttribute("aria-selected")).toBe("true");
  expect(tabs[1]?.getAttribute("aria-disabled")).toBe("true");
});

test("an empty range offers the next wider one that has a task, by a link", async () => {
  await open("none-today");
  const wider = screen.getByRole("link", { name: "Show last 7 days" });
  expect(wider.getAttribute("href")).toBe(
    "/storefront-00000001/metrics?range=7d",
  );
  expect(main()).toContain(
    "131 tasks have finished in this factory in all. 9 of them finished in the range “last 7 days”.",
  );
  expect(screen.queryByRole("group", { name: "Completed" })).toBeNull();
});

test("the split shows the groups of the server, each row a link to its tasks", async () => {
  await open("by-model");
  expect(cells("Tasks by model").slice(0, 2)).toEqual([
    [
      "Model",
      "Tasks",
      "Completed",
      "Failed",
      "Cancelled",
      "Completed with no extra help",
      "Time to completion, median",
    ],
    ["large-2", "28", "24", "2", "2", "75%", "14.33 min"],
  ]);
  const row = within(table("Tasks by model")).getByRole("link", {
    name: "large-2",
  });
  expect(row.getAttribute("href")).toContain("/tasks?ids=t-001%2Ct-002");
});

test("every measure of a tab that is built has a definition the server sends", () => {
  const ids = TABS.flatMap(({ parts = [] }) => [
    ...measuresOf(parts).map(({ id }) => id),
    ...parts.flatMap((part) =>
      part.kind === "table" && part.named ? [part.named.id] : [],
    ),
  ]);
  expect(ids.filter((id) => !Object.hasOwn(NUMBER_DEFINITIONS, id))).toEqual(
    [],
  );
  expect(new Set(ids).size).toBe(ids.length);
});
