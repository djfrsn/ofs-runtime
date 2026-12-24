/** What the Metrics page says, in the frame over its made-up server; its look: `test/browser/next/`. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NUMBER_DEFINITIONS } from "../../../../src/numbers/report.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { definitionsOf, TABS } from "./measures.ts";
import { BENCH } from "./metrics.bench.ts";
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
const kpi = (name: string) => screen.getByRole("group", { name });
const card = (name: string) => screen.getByRole("region", { name });
const table = (name: string) => screen.getByRole("table", { name });
const cells = (name: string) =>
  within(table(name))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));

const STATES = [
  [
    "ninety-days",
    "Tasks finishedAbout Tasks finished48↑ up 17% vs previous 90 days6 failed · 3 cancelled",
  ],
  ["by-model", "Tasks by modelEach task counted once"],
  [
    "one-worker",
    "Tasks finishedAbout Tasks finished17↓ down 59% vs previous 90 days1 failed · 2 cancelled",
  ],
  ["all-time", "Tasks finishedAbout Tasks finished486 failed · 3 cancelled"],
  [
    "one-task",
    "Tasks finishedAbout Tasks finished1↑ up new vs previous 90 days0 failed · 0 cancelled",
  ],
  ["none-today", "No task finished in this range: today."],
  ["none-in-range", "No task finished in this range: last 90 days."],
  ["none-ever", "No task of this factory has finished yet."],
  ["unreadable", "its state was written by a newer version of the runtime"],
  ["long-names", "implementation-checkpoint-implementation-checkpoint-"],
  ["fields-absent", "Tasks finished486 failed · 3 cancelled"],
  ["loading", "Tasks finishedLoading"],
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
  // The states of the Spend and the Efficiency tabs are in `spend.test.tsx`.
  expect(STATES.map(([state]) => state)).toEqual(
    [...BENCH.keys()].filter((state) => !/^(?:spend|efficiency)/.test(state)),
  );
});

test("the cards are the board's, in its order", async () => {
  await open("ninety-days");
  expect(
    screen.getAllByRole("group").flatMap((one) => {
      const name = one.getAttribute("aria-label");
      return one.classList.contains("ofs-kpi") && name !== null ? [name] : [];
    }),
  ).toEqual([
    "Tasks finished",
    "Median time to completion",
    "Done autonomously",
    "Interventions per task",
  ]);
  expect(
    within(screen.getByRole("main"))
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual([
    "Finished tasks",
    "Time to completion",
    "Human interventions",
    "Rework by stage",
    "Failed checks by name",
    "Permission denials",
    "Tasks by adapter",
  ]);
  expect(
    screen
      .getAllByRole("tab")
      .map((tab) => [
        tab.textContent,
        tab.getAttribute("aria-disabled") === "true",
      ]),
  ).toEqual([
    ["Spend", false],
    ["Efficiency", false],
    ["Scorers: Not built yet", true],
    ["Autonomy: Not built yet", true],
    ["Reliability", false],
  ]);
});

test("a number on a card says how far it is from the period before, what it is made of, and leads to its tasks", async () => {
  await open("ninety-days");
  const link = within(kpi("Tasks finished")).getByRole("link", { name: "48" });
  expect(link.getAttribute("href")).toContain(
    "/storefront-00000001/tasks?ids=t-001",
  );
  expect(kpi("Median time to completion").textContent).toBe(
    "Median time to completionAbout Median time to completion14m 20s↓ down 2m 40s vs previous 90 days90th percentile 1h 52m",
  );
  expect(kpi("Done autonomously").textContent).toContain(
    "60%↑ up 6 pts vs previous 90 days29 of 48 tasks that ended",
  );
  // A time is no list of tasks, so it is no link.
  expect(
    within(kpi("Median time to completion")).queryByRole("link"),
  ).toBeNull();
});

test("all time has nothing before it: no line of change under a number", async () => {
  await open("all-time");
  expect(kpi("Tasks finished").textContent).not.toContain("vs");
  expect(screen.getByRole("button", { name: /All time/ })).toBeDefined();
});

test("a period before with nothing in it: a count is new, and a time that was not recorded is a dash", async () => {
  await open("one-task");
  expect(kpi("Tasks finished").textContent).toContain(
    "up new vs previous 90 days",
  );
  expect(kpi("Median time to completion").textContent).toContain(
    "– vs previous 90 days",
  );
});

test("the tables and the bars have the server's counts, each a link to the tasks behind it", async () => {
  await open("ninety-days");
  expect(cells("Human interventions").slice(0, 2)).toEqual([
    ["Kind", "Count", "Per task"],
    ["Gate answers by a person", "22", "0.46"],
  ]);
  const rework = within(card("Rework by stage")).getAllByRole("listitem");
  expect(rework.map((row) => row.textContent)).toEqual([
    "implement9",
    "review4",
    "spec1",
  ]);
  expect(
    within(card("Rework by stage"))
      .getByRole("link", { name: "9" })
      .getAttribute("href"),
  ).toContain("/tasks?ids=");
  expect(card("Permission denials").textContent).toContain(
    "7 refused requests in 3 tasks",
  );
  expect(card("Permission denials").textContent).toContain(
    "git pushDenied 4In 3 tasksgit push origin HEAD:main",
  );
  expect(card("Human interventions").textContent).toContain(
    "Per finished task, last 90 days.",
  );
});

test("what the numbers read cannot fill is there, off, and says so", async () => {
  await open("ninety-days");
  for (const name of [
    /^Repo/,
    /^Automation/,
    /Arrange/,
    "Show the slowest",
    "Tasks by stage",
  ])
    expect(
      screen.getByRole("button", { name }).getAttribute("aria-disabled"),
    ).toBe("true");
  expect(
    screen
      .getByRole("button", { name: /^Worker ./ })
      .getAttribute("aria-disabled"),
  ).toBeNull();
});

test("a server that names no worker has the filter off, and no definition means no icon", async () => {
  await open("fields-absent");
  expect(
    screen
      .getByRole("button", { name: /^Worker ./ })
      .getAttribute("aria-disabled"),
  ).toBe("true");
  expect(
    screen.queryByRole("button", { name: "About Tasks finished" }),
  ).toBeNull();
});

test("the split is chosen beside its card, and the tasks of one worker are those of the filter", async () => {
  const server = await open("ninety-days");
  expect(cells("Tasks by adapter")[1]).toEqual([
    "claude",
    "35",
    "30",
    "3",
    "2",
    "14m 20s",
    "",
  ]);
  await act(async () => {
    screen.getByRole("button", { name: "Worker", pressed: false }).click();
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(server.services.addresses.current()).toContain("split=worker");
  expect(cells("Tasks by worker").map(([name]) => name)).toEqual([
    "Worker",
    "implementer",
    "reviewer",
    "not recorded",
  ]);
});

test("the tasks of one worker: the address says which, and the numbers are those the server sent for it", async () => {
  await open("one-worker");
  expect(screen.getByRole("button", { name: /^Worker ./ }).textContent).toBe(
    "Worker·reviewer",
  );
  expect(cells("Tasks")[1]?.slice(0, 2)).toEqual(["All tasks", "17"]);
});

test("a number with no task behind it is no link", () => {
  expect(tasksPlace("docs", [])).toBeUndefined();
});

const ids = (count: number) =>
  Array.from({ length: count }, (_, at) => `t-${at + 100000}`);

test("a set of tasks too large for an address has no link", () => {
  expect(tasksPlace("docs", ids(3))).toEqual({
    kind: "inside",
    path: "/docs/tasks?ids=t-100000%2Ct-100001%2Ct-100002",
  });
  expect(tasksPlace("docs", ids(2000))).toBeUndefined();
});

test("every number of a tab that is built has a definition the server sends", () => {
  const wanted = TABS.flatMap(definitionsOf);
  expect(wanted.length).toBeGreaterThan(10);
  expect(wanted.filter((id) => !Object.hasOwn(NUMBER_DEFINITIONS, id))).toEqual(
    [],
  );
});
