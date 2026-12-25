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
import { BENCH } from "./dashboard.bench.ts";
import { ACTING_STATES } from "./seed-acting.ts";
import { RUNNER_STATES } from "./seed-runner.ts";
import { FactoryCards } from "./factory-cards.tsx";
import { dashboardQuery } from "./reads.ts";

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
const counts = (name: string) =>
  within(card(name))
    .getAllByRole("listitem")
    .map((one) => one.textContent);
const needs = () => screen.getByRole("list", { name: "What waits on you" });
/** The links of the rows, without those of their pull requests. */
const rowLinks = () =>
  within(needs()).getAllByRole("link", { name: /^(?!Pull request )/ });
const rows = () =>
  rowLinks().map((row) => ({
    to: row.getAttribute("href"),
    name: row.querySelector(".ofs-rows-text")?.textContent,
    title: row.querySelector(".ofs-rows-text")?.getAttribute("title"),
    mark: row.firstElementChild?.firstElementChild?.getAttribute("data-state"),
    facts: [...(row.querySelector(".ofs-rows-facts")?.children ?? [])].map(
      (fact) => fact.textContent,
    ),
    button: row.parentElement?.querySelector("button:not(.ofs-pull-count)")
      ?.textContent,
  }));

test.each([
  [
    "nothing-waiting",
    "Inbox0 waitingacross every factoryNothing waiting on you",
  ],
  ["one-of-each", "Gate ship: Ship this change?"],
  ["many-waiting", "50 waiting"],
  ["no-factory", "No factory is registered on this machine"],
  ["one-factory", "Your factory and its runner."],
  ["one-factory-waits", "3 waiting"],
  ["six-factories", "design-kit"],
  ["cannot-run", "Can't run on this machine yet · 2 things to fix"],
  ["what-it-lacks", "No checkout of example-org/storefront"],
  ["folder-refused", "Role editor isn't mapped to an agent on this machine"],
  ["files-do-not-validate", "Files don't validate · 2 errors"],
  ["cannot-be-shown", "its state was written by a newer version"],
  ["runner-not-running", "Runner not running"],
  ["numbers-awaited", "Nothing waiting on you"],
  ["one-merged-none", "none merged"],
  ["none-merged", "none completed"],
  ["numbers-not-available", "not available"],
  ["looks-finished", "7c03e9a on main has 98% of its lines · storefront · 3d"],
  ["looks-finished-several", "9 waiting"],
  ["looks-finished-alone", "2 waiting"],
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
  expect(BENCH.size).toBe(24 + ACTING_STATES.length + RUNNER_STATES.length);
});

test("the Inbox has each gate, failed and held task of every factory, newest first, each leading to its task", async () => {
  await open("one-of-each");
  expect(screen.getByRole("region", { name: "Inbox" })).toBeTruthy();
  expect(rows()).toEqual([
    {
      to: "/release-train-00000003/tasks/t-held5",
      // It has no name and no key: the first line of its request.
      name: "Let a customer add a gift message",
      title: "Let a customer add a gift message · t-held5",
      mark: "held",
      facts: [
        "Held: the factory's files changed since it started",
        "Spec",
        "Manual",
        "release-train·5m",
      ],
      button: "Review change: Let a customer add a gift message",
    },
    {
      to: "/docs-site-00000002/tasks/t-fail31",
      name: "search-index",
      title: "search-index · X-search-31 · t-fail31",
      mark: "fail",
      facts: [
        "Failed at Security check: the check unit-tests failed 3 times · stage security-check",
        "Manual",
        "docs-site·31m",
      ],
      button: "Retry: search-index",
    },
    {
      to: "/storefront-00000001/tasks/t-open60",
      name: "checkout-limits",
      title: "checkout-limits · X-checkout-60 · t-open60",
      mark: "warn",
      facts: [
        "Waiting on you: Gate ship: Ship this change?",
        "Implement",
        "issues",
        "storefront·1h",
      ],
      button: "Review gate: checkout-limits",
    },
  ]);
  // The state's mark stands at the start of the row, and not a second time in its words.
  expect(needs().querySelector(".kit-pill .kit-mark")).toBeNull();
  expect(within(needs()).getByText("issues").parentElement?.title).toBe(
    "Started by the poll trigger issues for #60",
  );
  expect(within(needs()).getAllByText("Manual")[0]?.parentElement?.title).toBe(
    "Started by hand",
  );
  // The two that are not built are off; the retry works.
  const off = within(needs())
    .getAllByRole("button", { name: /^(?!.*checks passed)/ })
    .map((button) => button.getAttribute("aria-disabled"));
  expect(off).toEqual(["true", null, "true"]);
});

test("a factory's card has its counts by state, its open gates, what it completed and its cost", async () => {
  await open("one-of-each");
  expect(counts("storefront")).toEqual([
    "Waiting on you 1",
    "Running 2",
    "Queued 1",
    "Blocked not available",
    "Held 0",
    "Failed 0",
    "Completed · 7 days 9",
    "Retrying 1",
  ]);
  expect(counts("docs-site")).toEqual([
    "Waiting on you 0",
    "Running 0",
    "Queued 0",
    "Blocked not available",
    "Held 0",
    "Failed 1",
    "Completed · 7 days 9",
  ]);
  expect(counts("release-train")).toContain("Held 1");
  const noSlot = "1 more task waits to be run again and holds no slot.";
  expect(screen.getByRole("main").textContent).toContain(noSlot);
  const costs = (name: string) =>
    [...card(name).querySelectorAll("[data-look=small] > .ofs-fact")].map(
      (line) => line.textContent,
    );
  expect(costs("storefront")).toEqual([
    "Cost today ≥ $1,204.55",
    "Last 7 days $9.50 estimated",
  ]);
  expect(costs("docs-site")).toEqual([
    "Cost today not recorded",
    "Last 7 days ≥ $2.00 estimated",
  ]);
  expect(costs("release-train")).toEqual([
    "Cost today $4.20",
    "Last 7 days $37.85",
  ]);
  const note = "Lower bounds: some turns report no cost";
  expect(within(card("storefront")).getByText(note)).toBeTruthy();
  expect(within(card("release-train")).queryByText(note)).toBeNull();
});

test("a card has its repositories, and leads to its factory's pages; the title to the first-run ones", async () => {
  await open("one-of-each");
  const add = screen.getByRole("link", { name: "Add a factory" });
  expect(add.getAttribute("href")).toBe("/setup");
  const docs = within(card("docs-site"));
  expect(docs.getByText("docs-theme")).toBeTruthy();
  const links = docs
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("href")]);
  // Its name opens it, as the button does; the counts' own links are in `counts.test.tsx`.
  expect(links.filter(([, to]) => !to?.includes("?"))).toEqual([
    ["docs-site", "/docs-site-00000002/tasks"],
    ["Blueprint", "/docs-site-00000002/blueprint"],
    ["Open factory", "/docs-site-00000002/tasks"],
    ["Metrics", "/docs-site-00000002/metrics"],
  ]);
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
  expect(counts("storefront")).toContain("At an answered gate 1");
  // Two gates of one task are open, and the gate of another task is answered.
  const factory = madeUpCard("storefront", 0, {
    counts: { ...none, waiting_gate: 2 },
    openGates: 2,
  });
  const gates = ["g-1", "g-2"].map((id) => madeUpGate(factory, "one", { id }));
  const data = read(madeUpOverview({ factories: [factory], gates }));
  rerender(<FactoryCards data={data} hold={HOLD} />);
  expect(counts("storefront")[0]).toBe("Waiting on you 2");
  expect(counts("storefront")).toContain("At an answered gate 1");
});

test("a count of things to fix that changes leaves the keyboard on its link", () => {
  const { rerender } = render(drawnCard({ thingsToFix: 2 }));
  screen.getByRole("link", { name: /2 things to fix/ }).focus();
  rerender(drawnCard({ thingsToFix: 1 }));
  expect(document.activeElement?.textContent).toMatch(/1 thing to fix/);
});

const SIX_DAYS = "Last task 6 days ago · 54 tasks";
const TWO_DAYS =
  "Tasks can't start until the files validate\\. Last task 2 days ago · 54 tasks\\.";

test.each([
  [
    "cannot-run",
    "storefront",
    /yet · 2 things to fix/,
    /2 things to fix/,
    SIX_DAYS,
  ],
  // The server knows of no task that was created in it.
  [
    "cannot-run",
    "docs-site",
    /yet · 1 thing to fix/,
    /1 thing to fix/,
    "^54 tasks",
  ],
  [
    "files-do-not-validate",
    "storefront",
    /· 2 errors/,
    "View errors",
    TWO_DAYS,
  ],
])(
  "in the state %s the card of %s says %s and leads to its Blueprint",
  async (state, name, words, link, last) => {
    await open(state);
    expect(card(name).textContent).toMatch(words);
    const { href } = within(card(name)).getByRole<HTMLAnchorElement>("link", {
      name: link,
    });
    expect(new URL(href).pathname).toMatch(
      new RegExp(`^/${name}-0000000\\d/blueprint$`),
    );
    // Under what stops it the card has one line and its numbers, and neither the counts nor the cost.
    const said = card(name).querySelector(".kit-section-foot > :first-child");
    expect(said?.textContent).toMatch(new RegExp(`${last}$`));
    expect(within(card(name)).queryAllByRole("listitem")).toEqual([]);
    expect(card(name).textContent).not.toContain("Cost today");
    expect(card(name).querySelector(".kit-tile")).not.toBeNull();
  },
);

test("a factory that cannot be shown is named at the foot, with why", async () => {
  await open("cannot-be-shown");
  const row = screen.getByText("1 factory can't be shown").closest("details");
  expect(row?.querySelector("summary")?.textContent).toContain("docs-site");
  expect(row?.textContent).toMatch(/docs-site: its state was written by/);
});

test("what an older server does not say is drawn as not available", async () => {
  await open("fields-absent");
  const shop = card("storefront").textContent;
  for (const words of [
    "Held not available",
    "Completed · 7 days not available",
    "Whether it can run on this machine: not available",
    "Whether its files validate: not available",
  ])
    expect(shop).toContain(words);
  expect(main()).toContain("Held tasks: not available");
  // Neither how a task was started nor the stage it failed at: no chip, and the word alone.
  const facts = rows().map((row) => row.facts);
  expect(facts).toEqual([
    ["Waiting on you: Gate ship: Ship this change?", "Implement", "9m"],
    ["Failed: the check unit-tests failed 3 times", "12m"],
  ]);
});

test.each([
  [
    "nothing-waiting",
    ["Runner running", "2 of 4 slots in use", "3 queued"],
    false,
  ],
  [
    "runner-not-running",
    ["Runner not running", "0 of 4 slots in use", "12 queued"],
    true,
  ],
])(
  "in the state %s the runner's line is %j",
  async (state, line, startable) => {
    await open(state);
    for (const words of [...line, "Live · updated just now"])
      expect(screen.getByRole("main").textContent).toContain(words);
    const start = screen.queryByRole("button", { name: "Start runner" });
    expect(start !== null).toBe(startable);
  },
);

const OPEN_CONFIG = '${EDITOR:-vi} "${OFS_HOME:-$HOME/.ofs}/config.yaml"';

test.each([
  ["nothing-waiting", "Change", "Parallel tasks", OPEN_CONFIG],
  ["runner-not-running", "Change", "Parallel tasks", OPEN_CONFIG],
  ["runner-not-running", "Start runner", "Start the runner", "ofs start"],
])(
  "in the state %s, behind %j is the command to copy",
  async (state, button, title, command) => {
    await open(state);
    expect(screen.queryByText(command)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: button }));
    await pass();
    const popover = screen.getByRole("dialog", { name: title });
    expect(within(popover).getByText(command).tagName).toBe("CODE");
    expect(within(popover).getByRole("button", { name: /Copy/ })).toBeTruthy();
  },
);

test("the page says that it is paused when the top bar does", async () => {
  const { breakStream } = await open("nothing-waiting");
  act(() => breakStream());
  await pass(0);
  const said = within(screen.getByRole("main")).getByText(/^Paused since/);
  expect(screen.getByRole("banner").textContent).toContain(said.textContent);
});

test("a gate that opens is in the list by the live stream, and waits while the pointer is at it", async () => {
  const { openGates } = await open("one-of-each");
  fireEvent.pointerEnter(needs());
  act(() => openGates(1));
  await pass();
  expect(rows()).toHaveLength(3);
  expect(main()).toContain("1 change is shown when you move away");
  // The card, which moves nothing when its count changes, is current.
  expect(counts("storefront")[0]).toBe("Waiting on you 2");
  fireEvent.pointerLeave(needs());
  await pass();
  expect(rows()).toHaveLength(4);
  expect(main()).not.toContain("when you move away");
});

test("a gate that opens waits also while the pointer is at a button under the list", async () => {
  const { openGates } = await open("one-of-each");
  const button = within(card("docs-site")).getByRole("link", {
    name: "Open factory",
  });
  fireEvent.pointerEnter(button);
  act(() => openGates(1));
  await pass();
  expect(rows()).toHaveLength(3);
  fireEvent.pointerLeave(button);
  await pass();
  expect(rows()).toHaveLength(4);
});

test("a gate that opens waits while the keyboard goes from row to row, until it leaves the list", async () => {
  const { openGates } = await open("one-of-each");
  const [first, second] = rowLinks();
  if (first === undefined || second === undefined) throw new Error("no rows");
  const count = () => rowLinks().length;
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
  const link = within(card("storefront")).getByRole("link", {
    name: /things to fix/,
  });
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
  fireEvent.pointerEnter(screen.getByText(/Nothing waiting on you/));
  act(() => openGates(1));
  await pass();
  expect(rows()[0]?.name).toBe("checkout-limits");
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
  expect(rows()[0]?.to).toMatch(/t-held5$/);
});

/** What the Dashboard makes of an answer. */
function read(answer: Partial<OverviewResponse>) {
  const { select } = dashboardQuery(() => Promise.reject(new Error("unused")));
  if (select === undefined) throw new Error("it selects nothing");
  return select({ ...answer });
}
