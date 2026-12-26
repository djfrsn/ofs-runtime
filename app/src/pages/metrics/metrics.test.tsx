/** What the Metrics page says, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NUMBER_DEFINITIONS } from "../../../../src/numbers/report.ts";
import type { Ask } from "../../data/reads.ts";
import { switchExperimental } from "../../shell/experimental.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { definitionsOf, TABS } from "./measures.ts";
import { BENCH } from "./metrics.bench.ts";
import { READY } from "./seed.ts";
import { SPEND_READY } from "./spend-seed.ts";
import { tasksPlace } from "./parts.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string, pages?: Parameters<typeof seededServer>[1]) {
  const server = seededServer(`metrics/${state}`, pages);
  if (server === undefined) throw new Error(`no state ${state}`);
  const asked: string[] = [];
  const ask: Ask = (path, ...rest) => {
    asked.push(path);
    return server.services.ask(path, ...rest);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./metrics.tsx"));
  await pass();
  return { ...server, asked };
}

const main = () => screen.getByRole("main").textContent;
const card = (name: string) => screen.getByRole("region", { name });
const table = (name: string) => screen.getByRole("table", { name });
const cells = (name: string) =>
  within(table(name))
    .getAllByRole("row")
    .map((row) => [...row.children].map((cell) => cell.textContent));

const STATES = [
  [
    "ninety-days",
    "Done autonomouslyAbout Done autonomously64%268 of 420 tasks that ended",
  ],
  ["by-model", "Tasks by modelEach task counted once"],
  [
    "one-worker",
    "Done autonomouslyAbout Done autonomously64%77 of 121 tasks that ended",
  ],
  ["one-automation", "Automation·Dependency updates"],
  ["none-of-automation", "No task that matches the filters has finished yet."],
  [
    "all-time",
    "Done autonomouslyAbout Done autonomously64%268 of 420 tasks that ended",
  ],
  ["too-few", "7 tasks ended in the last 7 days."],
  ["days-without", "2 of these 7 days had none."],
  ["nobody-needed", "It didn’t need you in the last 30 days"],
  ["better", "104 of 146 tasks that ended · was 58%"],
  ["worse", "62 of 127 tasks that ended · was 63%"],
  [
    "one-task",
    "Done autonomouslyAbout Done autonomously100%1 of 1 task that ended",
  ],
  ["none-today", "No task finished in this range: today."],
  ["none-in-range", "No task finished in this range: last 90 days."],
  ["none-ever", "No task of this factory has finished yet."],
  ["unreadable", "its state was written by a newer version of the runtime"],
  ["long-names", "implementation-checkpoint-implementation-checkpoint-"],
  [
    "fields-absent",
    "Done autonomouslyAbout Done autonomously64%268 of 420 tasks that ended",
  ],
  ["loading", "Done autonomouslyAbout Done autonomouslyLoading"],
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
  // Those of the Spend and the Efficiency tabs are in `spend.test.tsx`, a plugin's in `plugin-tab.test.tsx`.
  expect(STATES.map(([state]) => state)).toEqual(
    [...BENCH.keys()].filter(
      (state) => !/^(?:spend|efficiency|plugin)/.test(state),
    ),
  );
});

test("the cards are the board's, in its order", async () => {
  await open("ninety-days");
  expect(
    screen.getAllByRole("group").flatMap((one) => {
      const name = one.getAttribute("aria-label");
      return one.classList.contains("ofs-autonomy-tile") && name !== null
        ? [name]
        : [];
    }),
  ).toEqual([
    "Done autonomously",
    "Needed you",
    "You steered",
    "Mean work between interrupts",
  ]);
  expect(
    within(screen.getByRole("main"))
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual([
    "Done autonomously and times it needed you, by day",
    "What it needed you for",
    "How you steered",
    "Returned by QA",
    "Finished tasks",
    "Time to completion",
    "Rework by stage",
    "Failed checks by name",
    "Reviews at high risk",
    "What made tasks high risk",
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
    ["Productivity: Not built yet", true],
    ["Autonomy: Not built yet", true],
    ["Reliability", false],
  ]);
});

test("a count leads to its tasks, and a time to its slowest", async () => {
  await open("ninety-days");
  const link = within(card("Finished tasks")).getByRole("link", {
    name: "386",
  });
  expect(link.getAttribute("href")).toContain(
    "/storefront-00000001/tasks?ids=t-001",
  );
  expect(card("Time to completion").textContent).toContain("14m 20s");
  expect(
    within(card("Time to completion"))
      .getAllByRole("link")
      .map((one) => one.textContent),
  ).toEqual(["Show the slowest"]);
});

test("the bars and the rows that open have the server's counts, each a link to the tasks behind it", async () => {
  await open("ninety-days");
  const rework = within(card("Rework by stage")).getAllByRole("listitem");
  expect(rework.map((row) => row.textContent)).toEqual([
    "Implement89",
    "Review39",
    "Spec12",
  ]);
  expect(
    within(card("Rework by stage"))
      .getByRole("link", { name: "89" })
      .getAttribute("href"),
  ).toContain("/tasks?ids=");
  expect(card("Permission denials").textContent).toContain(
    "7 refused requests in 3 tasks",
  );
  expect(card("Permission denials").textContent).toContain(
    "git pushDenied 4In 3 tasks4 × pushing is the runtime’s job, not the agent’sgit push origin HEAD:main",
  );
  // Every kind of request is shut until a reader opens it.
  expect(
    within(card("Permission denials")).queryAllByRole("button", {
      expanded: true,
    }),
  ).toEqual([]);
});

const rowsOf = (name: string) =>
  within(card(name))
    .getAllByRole("listitem")
    .map((row) => row.textContent);

test("the reviews at high risk: what they ran on, and the rules behind them, most first", async () => {
  await open("ninety-days");
  expect(rowsOf("Reviews at high risk")).toEqual([
    "on the escalation12",
    "no escalation to run on62",
  ]);
  expect(rowsOf("What made tasks high risk")).toEqual([
    "rule 2: payments/**, **/package.json41",
    "rule 1: 400 or more changed lines18",
    "no rule3",
  ]);
  expect(
    within(card("What made tasks high risk"))
      .getByRole("link", { name: "41" })
      .getAttribute("href"),
  ).toContain("/tasks?ids=");
});

test.each([
  ["one-task", "No review was at high risk."],
  ["fields-absent", "Not recorded"],
])("the cards of high risk in the state %s say %j", async (state, words) => {
  await open(state);
  for (const name of ["Reviews at high risk", "What made tasks high risk"])
    expect(card(name).textContent).toContain(words);
});

test("what the numbers read cannot fill is there, off, and says so", async () => {
  await open("ninety-days");
  expect(
    screen.getByRole("button", { name: /^Repo/ }).getAttribute("aria-disabled"),
  ).toBe("true");
  for (const name of [/^Worker ./, /^Automation ./])
    expect(
      screen.getByRole("button", { name }).getAttribute("aria-disabled"),
    ).toBeNull();
});

test("an adapter has its mark before its name, and tasks that name none have none", async () => {
  await open("ninety-days");
  const marks = [
    ...card("Tasks by adapter").querySelectorAll(
      "td :is([data-mark], [data-letters]), th :is([data-mark], [data-letters])",
    ),
  ];
  expect(marks.map((mark) => mark.parentElement?.textContent)).toEqual([
    "claude-code",
    "codex",
    "opencode",
  ]);
});

test("a server that names no worker and no automation has those filters off", async () => {
  await open("fields-absent");
  for (const name of [/^Worker ./, /^Automation ./])
    expect(
      screen.getByRole("button", { name }).getAttribute("aria-disabled"),
    ).toBe("true");
});

test("the split is chosen beside its card, and the tasks of one worker are those of the filter", async () => {
  const server = await open("ninety-days");
  expect(cells("Tasks by adapter")[1]).toEqual([
    "claude-code",
    "309",
    "290",
    "12",
    "7",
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
  expect(cells("Tasks")[1]?.slice(0, 2)).toEqual(["All tasks", "121"]);
});

test("the filter Automation: the numbers are those of its tasks, on every tab, and the address keeps it", async () => {
  // One server that answers the reads of every tab.
  const answers = new Map([...READY, ...SPEND_READY]);
  const server = await open("whole", {
    metrics: new Map([["whole", { name: "Whole", answers }]]),
  });
  server.asked.length = 0;
  const { addresses } = server.services;
  fireEvent.click(screen.getByRole("button", { name: /^Automation ./ }));
  await pass();
  fireEvent.click(
    screen.getByRole("menuitemradio", { name: "Dependency updates" }),
  );
  await pass();
  expect(
    new URLSearchParams(addresses.current().split("?")[1]).get("automation"),
  ).toBe("Dependency updates");
  expect(
    cells("Tasks by adapter").map(([name, count]) => [name, count]),
  ).toEqual([
    ["Adapter", "Tasks"],
    ["implementer", "40"],
  ]);
  for (const name of ["Spend", "Efficiency", "Reliability"]) {
    fireEvent.click(screen.getByRole("tab", { name }));
    await pass();
    expect(addresses.current()).toContain("automation=Dependency");
    expect(
      screen.getByRole("button", { name: /^Automation ./ }).textContent,
    ).toBe("Automation·Dependency updates");
  }
  // The address opened again shows the same.
  const at = addresses.current().split("/").slice(2).join("/");
  cleanup();
  await open("again", {
    metrics: new Map([["again", { name: "Again", at, answers }]]),
  });
  expect(cells("Tasks by adapter")[1]?.slice(0, 2)).toEqual([
    "implementer",
    "40",
  ]);
  // Every read of numbers since the choice was of that automation's tasks.
  const reads = server.asked.filter((path) =>
    /^\/api\/(?:numbers|spend)/.test(path),
  );
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.filter((path) => !path.includes("automation="))).toEqual([]);
});

test("an automation that finished no task says so, with the way back to every task", async () => {
  const { services } = await open("none-of-automation");
  fireEvent.click(screen.getByRole("link", { name: "Show every task" }));
  await pass();
  expect(services.addresses.current()).not.toContain("automation");
  expect(main()).toContain("268 of 420 tasks that ended");
});

/** What else than its tasks the link of that name chooses on the Tasks page. */
const query = (name: string) => {
  const to = screen.getByRole("link", { name }).getAttribute("href") ?? "";
  expect(to).toMatch(/^\/storefront-00000001\/tasks\?/);
  const { ids = "", ...rest } = Object.fromEntries(
    new URLSearchParams(to.split("?")[1]),
  );
  expect(ids).toMatch(/^t-/);
  return rest;
};

test("the links at the foot of a card open the list of its tasks, in the order they name", async () => {
  await open("ninety-days");
  expect(query("Show the slowest")).toEqual({ sort: "slowest", view: "list" });
  expect(query("Tasks by stage")).toEqual({ sort: "stage", view: "list" });
});

test.each(["ninety-days", "spend", "efficiency", "plugin"])(
  "the tab of %s has no button to arrange the page",
  async (state) => {
    await open(state);
    expect(main()).not.toBe("");
    expect(screen.queryByRole("button", { name: /Arrange/ })).toBeNull();
  },
);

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

test("the tab Scorers is there only while the experimental features are shown", async () => {
  const { services } = await open("ninety-days");
  expect(screen.queryByRole("tab", { name: /Scorers/ })).toBeNull();
  act(() => switchExperimental(services.openStorage, true));
  expect(screen.getByRole("tab", { name: /Scorers/ })).toBeDefined();
});
