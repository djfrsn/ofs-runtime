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
import type { OverviewResponse } from "../../../../src/ui/server/api-types.ts";
import { madeUpCard, madeUpOverview } from "../../data/made-up.ts";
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
const needs = () => screen.getByRole("table", { name: "What needs you" });
const rows = () =>
  within(needs())
    .getAllByRole("row")
    .slice(1)
    .map((row) => ({
      to: row.querySelector("a")?.getAttribute("href"),
      cells: [...row.querySelectorAll("td")].map((cell) => cell.textContent),
    }));

test.each([
  ["nothing-waiting", "Nothing needs you"],
  ["one-of-each", "Gate ship: Ship this change?"],
  ["many-waiting", "1 to 6 of 50 rows"],
  ["no-factory", "No factory is registered on this machine"],
  ["one-factory", "ofs register path/to/factory"],
  ["six-factories", "design-kit"],
  ["cannot-run", "Cannot run on this machine, 2 things to fix"],
  ["files-do-not-validate", "Files do not validate, 2 errors"],
  ["cannot-be-shown", "its state was written by a newer version"],
  ["runner-not-running", "Not running"],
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
  expect(rows().slice(0, 3)).toMatchObject([
    {
      to: "/release-train-00000003/tasks/t-held5",
      cells: [
        "t-held5 · Let a customer add a gift message",
        "Held: the factory's files changed since it started",
        "release-train",
        expect.stringContaining("2026"),
      ],
    },
    {
      to: "/docs-site-00000002/tasks/t-fail31",
      cells: [
        "X-search-31 · search-index",
        "Failed: the check unit-tests failed 3 times",
        "docs-site",
        expect.stringContaining("2026"),
      ],
    },
    {
      to: "/storefront-00000001/tasks/t-open60",
      cells: [
        "X-checkout-60 · checkout-limits",
        "Gate ship: Ship this change?",
        "storefront",
        expect.stringContaining("2026"),
      ],
    },
  ]);
});

test("a factory's card has its counts by state, its open gates, what it completed and its cost", async () => {
  await open("one-of-each");
  const shop = card("storefront").textContent;
  for (const words of [
    /Open gates\s*1/,
    /Completed in 7 days\s*9/,
    /Cost today\s*1,204.55\s*USD, in part/,
    /Cost in 7 days\s*9.5\d*\s*USD, estimated/,
    /Queued\s*1/,
    /Running\s*2/,
    /At a gate\s*1/,
    /Held\s*0/,
    /Retrying\s*1/,
    /Completed\s*1,204/,
    /Failed\s*0/,
    /Cancelled\s*3/,
  ])
    expect(shop).toMatch(words);
  expect(card("release-train").textContent).toMatch(/Held\s*1/);
  expect(card("docs-site").textContent).toMatch(/Cost today\s*Not recorded/);
  expect(card("docs-site").textContent).toMatch(
    /Cost in 7 days\s*2\s*USD, partial estimate/,
  );
});

test("a count of things to fix that changes leaves the keyboard on its link", () => {
  const drawn = (thingsToFix: number) => {
    const factories = [madeUpCard("storefront", 0, { thingsToFix })];
    return <FactoryCards data={read(madeUpOverview({ factories }))} />;
  };
  const { rerender } = render(drawn(2));
  screen.getByRole("link", { name: /2 things to fix/ }).focus();
  rerender(drawn(1));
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
    /Completed in 7 days\s*Not available/,
    /Held\s*Not available/,
    /Whether it can run on this machine: not available/,
    /Whether its files validate: not available/,
  ])
    expect(shop).toMatch(words);
});

test.each([
  ["nothing-waiting", "Running", "2", "3", "ofs stop"],
  ["runner-not-running", "Not running", "0", "12", "ofs start"],
])(
  "in the state %s the runner is %s, with its slots, its queue and a command",
  async (state, word, slots, queued, command) => {
    await open(state);
    const runner = card("Runner");
    expect(within(runner).getByText(word)).toBeTruthy();
    expect(runner.textContent).toMatch(
      new RegExp(`Slots in use\\s*${slots}\\s*of 4`),
    );
    expect(runner.textContent).toMatch(new RegExp(`Tasks queued\\s*${queued}`));
    expect(within(runner).getByText(command).tagName).toBe("CODE");
    expect(runner.textContent).toContain("limits.parallelRuns");
  },
);

test("a gate that opens is in the list by the live stream, and waits while the pointer is at it", async () => {
  const { openGates } = await open("one-of-each");
  const count = () => rows().filter(({ to }) => to !== undefined).length;
  fireEvent.pointerEnter(needs());
  act(() => openGates(1));
  await pass();
  expect(count()).toBe(3);
  expect(main()).toContain("1 change is shown when you leave the list");
  // The card, which moves nothing when its count changes, is current.
  expect(card("storefront").textContent).toMatch(/Open gates\s*2/);
  fireEvent.pointerLeave(needs());
  await pass();
  expect(count()).toBe(4);
  expect(main()).not.toContain("when you leave the list");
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

test("the first row comes also while the pointer is at the empty list", async () => {
  const { openGates } = await open("nothing-waiting");
  fireEvent.pointerEnter(needs());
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
  expect(() => read({ gates: [] })).toThrow(/machine/);
});
