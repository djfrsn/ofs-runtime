/** What the Dashboard says, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  FactoryCardView,
  OverviewResponse,
} from "../../../../src/ui/server/api-types.ts";
import { madeUpCard, madeUpGate, madeUpOverview } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { DASHBOARD_BENCH } from "./dashboard.bench.ts";
import { FactoryCards } from "./factory-cards.tsx";
import { dashboardQuery } from "./reads.ts";
import { FIELDS_ABSENT, MANY_WAITING } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`dashboard/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./dashboard.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main").textContent;
const card = (name: string) => screen.getByRole("region", { name });
const needs = () => screen.getByRole("list", { name: "What needs you" });
const rows = () =>
  within(needs())
    .getAllByRole("link")
    .map((row) => ({
      to: row.getAttribute("href"),
      cells: [...row.children].map((cell) => cell.textContent),
    }));

test.each([
  ["nothing-waiting", "Nothing needs you"],
  ["one-of-each", "Gate ship: Ship this change?"],
  ["many-waiting", "50 waiting"],
  ["no-factory", "No factory is registered on this machine"],
  ["one-factory", "ofs register path/to/factory"],
  ["six-factories", "design-kit"],
  ["cannot-run", "Cannot run on this machine, 2 things to fix"],
  ["files-do-not-validate", "Files do not validate, 2 errors"],
  ["cannot-be-shown", "its state was written by a newer version"],
  ["runner-not-running", "Runner not running"],
  ["long-names", "with-a-name-that-does-not-fit (storefront"],
  ["fields-absent", "Held tasks: not available"],
  ["loading", "Loading the runner"],
  ["unavailable", "The control room's server does not answer"],
])("the state %s says %j, and React reports nothing", async (state, words) => {
  const reported = vi.spyOn(console, "error").mockReturnValue();
  await open(state);
  await pass(3000);
  expect(main()).toContain(words);
  expect(reported.mock.calls).toEqual([]);
  reported.mockRestore();
});

test("no state of the workbench is missing from the test above", () => {
  expect(DASHBOARD_BENCH.size).toBe(14);
});

test("Needs you has each gate, failed and held task of every factory, newest first, each leading to its task", async () => {
  await open("one-of-each");
  expect(rows()).toEqual([
    {
      to: "/release-train-00000003/tasks/t-held5",
      cells: [
        "t-held5 · Let a customer add a gift message",
        "Held: the factory's files changed since it started",
        "release-train",
        "5 min",
      ],
    },
    {
      to: "/docs-site-00000002/tasks/t-fail31",
      cells: [
        "X-search-31 · search-index",
        "Failed: the check unit-tests failed 3 times",
        "docs-site",
        "31 min",
      ],
    },
    {
      to: "/storefront-00000001/tasks/t-open60",
      cells: [
        "X-checkout-60 · checkout-limits",
        "Gate ship: Ship this change?",
        "storefront",
        "1 h",
      ],
    },
  ]);
});

test("a factory's card has its counts by state, its open gates, what it completed and its cost", async () => {
  await open("one-of-each");
  const lines = (name: string) =>
    [...card(name).querySelectorAll("p")].map((line) =>
      line.textContent.trim(),
    );
  expect(lines("storefront")).toEqual([
    "1 open gate 2 running 1 retrying 1 queued 1,204 done 3 cancelled",
    "9 completed in 7 days",
    "Cost 1,204.55 USD in part today, 9.50 estimated in 7 days",
  ]);
  expect(lines("docs-site")).toEqual([
    "1 failed 7 done",
    "9 completed in 7 days",
    "Cost not recorded today, 2.00 USD partial estimate in 7 days",
  ]);
  expect(lines("release-train")).toEqual([
    "1 held 2 running 1 queued 48 done 3 cancelled",
    "9 completed in 7 days",
    "Cost 4.20 USD today, 37.85 in 7 days",
  ]);
  const marks = [...card("storefront").querySelectorAll(".kit-mark")];
  expect(marks.map((mark) => mark.getAttribute("data-state"))).toEqual([
    "warn",
    "run",
    "run",
    "none",
    "ok",
    "none",
  ]);
  // All is well there, so nothing is said of the machine or the files.
  expect(within(card("storefront")).queryByRole("link")).toBeNull();
});

const HOLD = {
  onPointerEnter: vi.fn(),
  onPointerLeave: vi.fn(),
  onFocus: vi.fn(),
  onBlur: vi.fn(),
};

const drawnCard = (other: Partial<FactoryCardView>) => {
  const factories = [madeUpCard("storefront", 0, other)];
  return (
    <FactoryCards data={read(madeUpOverview({ factories }))} hold={HOLD} />
  );
};

test("a factory with no task says so", () => {
  const counts = {
    queued: 0,
    running: 0,
    waiting_gate: 0,
    waiting_retry: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  render(drawnCard({ counts }));
  expect(card("storefront").textContent).toContain("No task yet");
});

test("a task whose gate is answered is counted until a runner takes it", () => {
  const none = {
    queued: 0,
    running: 0,
    waiting_retry: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  };
  const { rerender } = render(
    drawnCard({ counts: { ...none, waiting_gate: 1 }, openGates: 0 }),
  );
  const line = () => card("storefront").querySelector("p")?.textContent.trim();
  expect(line()).toBe("1 at an answered gate");
  // Two gates of one task are open, and the gate of another task is answered.
  const factory = madeUpCard("storefront", 0, {
    counts: { ...none, waiting_gate: 2 },
    openGates: 2,
  });
  const gates = ["g-1", "g-2"].map((id) => madeUpGate(factory, "one", { id }));
  const data = read(madeUpOverview({ factories: [factory], gates }));
  rerender(<FactoryCards data={data} hold={HOLD} />);
  expect(line()).toBe("2 open gates 1 at an answered gate");
});

test.each([
  [1332, "3"],
  [1100, "3"],
  [1099, "2"],
  [700, "2"],
  [699, "1"],
])("in a window %i wide %s cards stand in a row", (width, columns) => {
  const was = window.innerWidth;
  render(drawnCard({}));
  act(() => {
    window.innerWidth = width;
    window.dispatchEvent(new Event("resize"));
  });
  const grid = document.querySelector<HTMLElement>(".ofs-grid");
  expect(grid?.style.getPropertyValue("--columns")).toBe(columns);
  window.innerWidth = was;
});

test("a count of things to fix that changes leaves the keyboard on its link", () => {
  const { rerender } = render(drawnCard({ thingsToFix: 2 }));
  screen.getByRole("link", { name: /2 things to fix/ }).focus();
  rerender(drawnCard({ thingsToFix: 1 }));
  expect(document.activeElement?.textContent).toMatch(/1 thing to fix/);
});

test.each([
  ["cannot-run", "storefront", "Cannot run on this machine, 2 things to fix"],
  ["cannot-run", "docs-site", "Cannot run on this machine, 1 thing to fix"],
  ["files-do-not-validate", "storefront", "Files do not validate, 2 errors"],
])(
  "in the state %s the card of %s says %j and leads to its Blueprint",
  async (state, name, words) => {
    await open(state);
    const link = within(card(name)).getByRole("link", { name: words });
    expect(link.getAttribute("href")).toMatch(
      new RegExp(`^/${name}-0000000\\d/blueprint$`),
    );
  },
);

test("a factory that cannot be shown has a card that says why", async () => {
  await open("cannot-be-shown");
  expect(card("docs-site").textContent).toMatch(
    /Cannot be shown.*written by a newer version/,
  );
});

test("what an older server does not say is drawn as not available", async () => {
  await open("fields-absent");
  const shop = card("storefront").textContent;
  for (const words of [
    "Completed in 7 days: not available",
    "Whether it can run on this machine: not available",
    "Whether its files validate: not available",
  ])
    expect(shop).toContain(words);
  expect(main()).toContain("Held tasks: not available");
});

test.each([
  [
    "nothing-waiting",
    ["Runner running", "2 of 4 slots in use", "3 tasks queued"],
    "ofs stop",
  ],
  [
    "runner-not-running",
    ["Runner not running", "0 of 4 slots in use", "12 tasks queued"],
    "ofs start",
  ],
])(
  "in the state %s the runner's line is %j, with the commands behind its button",
  async (state, line, command) => {
    await open(state);
    for (const words of line)
      expect(within(screen.getByRole("main")).getByText(words)).toBeTruthy();
    expect(screen.queryByText(command)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "How" }));
    await pass();
    const how = screen.getByRole("dialog", { name: "The runner" });
    expect(within(how).getByText(command).tagName).toBe("CODE");
    expect(how.textContent).toContain("limits.parallelRuns");
    expect(how.textContent).toContain("config.yaml");
  },
);

test("a gate that opens is in the list by the live stream, and waits while the pointer is at it", async () => {
  const { openGates } = await open("one-of-each");
  fireEvent.pointerEnter(needs());
  act(() => openGates(1));
  await pass();
  expect(rows()).toHaveLength(3);
  expect(main()).toContain("1 change is shown when you move away");
  // The card, which moves nothing when its count changes, is current.
  expect(card("storefront").textContent).toContain("2 open gates");
  fireEvent.pointerLeave(needs());
  await pass();
  expect(rows()).toHaveLength(4);
  expect(main()).not.toContain("when you move away");
});

test("a gate that opens waits also while the pointer is at a button under the list", async () => {
  const { openGates } = await open("one-of-each");
  const copy = within(card("Add a factory")).getByRole("button");
  fireEvent.pointerEnter(copy);
  act(() => openGates(1));
  await pass();
  expect(rows()).toHaveLength(3);
  fireEvent.pointerLeave(copy);
  await pass();
  expect(rows()).toHaveLength(4);
});

test("a gate that opens waits while the keyboard goes from row to row, until it leaves the list", async () => {
  const { openGates } = await open("one-of-each");
  const [first, second] = within(needs()).getAllByRole("link");
  if (first === undefined || second === undefined) throw new Error("no rows");
  const count = () => within(needs()).getAllByRole("link").length;
  act(() => first.focus());
  act(() => openGates(1));
  await pass();
  expect(count()).toBe(3);
  // A browser draws between the blur of one row and the focus of the next.
  fireEvent.blur(first, { relatedTarget: second });
  expect(count()).toBe(3);
  act(() => second.focus());
  expect(count()).toBe(3);
  act(() => second.blur());
  expect(count()).toBe(4);
});

test("a gate that opens is shown once the link that had the keyboard is gone", async () => {
  const server = seededServer("dashboard/one-of-each");
  if (server === undefined) throw new Error("no such state");
  let thingsToFix = 2;
  const ask = async (path: string) => {
    const response = await server.services.ask(path);
    if (path !== "/api/overview") return response;
    const overview: OverviewResponse = await response.json();
    for (const one of overview.factories) one.thingsToFix = thingsToFix;
    return Response.json(overview);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./dashboard.tsx"));
  await pass();
  const link = within(card("storefront")).getByRole("link");
  act(() => link.focus());
  act(() => server.openGates(1));
  await pass();
  expect(rows()).toHaveLength(3);
  thingsToFix = 0;
  act(() => server.openGates(1));
  await pass();
  expect(link.isConnected).toBe(false);
  expect(rows()).toHaveLength(5);
});

test("the first row comes also while the pointer is at the empty list", async () => {
  const { openGates } = await open("nothing-waiting");
  fireEvent.pointerEnter(screen.getByText(/Nothing needs you/));
  act(() => openGates(1));
  await pass();
  expect(rows()[0]?.cells[0]).toBe("t-new0 · checkout-limits");
});

test("when the server stops answering, the last good data stays and says how old it is", async () => {
  const server = seededServer("dashboard/one-of-each");
  if (server === undefined) throw new Error("no such state");
  const ask = vi.fn(server.services.ask);
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./dashboard.tsx"));
  await pass();
  ask.mockRejectedValue(new Error("off"));
  act(() => server.openGates(1));
  await pass(5000);
  expect(main()).toContain("Last good data");
  expect(rows()[0]?.cells[0]).toMatch(/^t-held5/);
});

/** What the Dashboard makes of an answer. */
function read(answer: Partial<OverviewResponse>) {
  const { select } = dashboardQuery(() => Promise.reject(new Error("unused")));
  if (select === undefined) throw new Error("it selects nothing");
  return select({ ...answer });
}

test("the server's whole answer is read, and the held tasks may be absent", () => {
  expect(read(MANY_WAITING).held).toHaveLength(16);
  expect(read(FIELDS_ABSENT).held).toBeUndefined();
});

test.each(["completedWeek", "thingsToFix", "fileErrors"] as const)(
  "a card without %s is read, with the others as they are",
  (absent) => {
    const given = madeUpCard("storefront", 0);
    delete given[absent];
    const [found] = read(madeUpOverview({ factories: [given] })).factories;
    expect(given).toMatchObject(found ?? { found });
    const others = ["completedWeek", "thingsToFix", "fileErrors"].filter(
      (field) => field !== absent,
    );
    for (const field of others) expect(found).toHaveProperty(field);
    expect(found).not.toHaveProperty(absent);
  },
);

test("an answer without a field that is always there is refused", () => {
  expect(() => read({ now: "", gates: [] })).toThrow(/machine/);
});
