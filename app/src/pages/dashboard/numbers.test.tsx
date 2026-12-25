/**
 * The three numbers of the last 30 days, and what the page leaves out where one factory is
 * registered. Where they stand and that nothing moves: `test/browser/next/dashboard.test.ts`; the
 * numbers themselves: `test/ui/headlines.test.ts`.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  madeUpCard,
  madeUpHeadlines,
  madeUpNumbers,
  madeUpOverview,
} from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { BENCH } from "./dashboard.bench.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string, other: Partial<PageState> = {}) {
  const bench = BENCH.get(state);
  if (bench === undefined) throw new Error(`no state ${state}`);
  const server = seededServer(`dashboard/${state}`, {
    dashboard: new Map([[state, { ...bench, ...other }]]),
  });
  if (server === undefined) throw new Error("no server");
  const ask = vi.fn(server.services.ask);
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./dashboard.tsx"));
  await pass();
  return { ...server, ask };
}

/** The numbers in a place: the label of each and what stands after it. */
const numbersIn = (place: HTMLElement) =>
  within(place)
    .getAllByRole("button")
    .filter((one) => one.classList.contains("ofs-trend-number"))
    .map((one) => [
      one.firstElementChild?.textContent,
      one.querySelector(".ofs-trend-number-value")?.textContent,
      within(one).queryByRole("img", { hidden: true }) !== null,
    ]);

const bar = () => screen.getByRole("banner");
const card = (name: string) => screen.getByRole("region", { name });
const main = () => screen.getByRole("main").textContent;
const cardGroups = () =>
  within(screen.getByRole("main")).queryAllByRole("group", {
    name: "The last 30 days of this factory",
  });

const TOTAL = [
  ["Cost per merged PR", "≥ $4.87", true],
  ["Shipped", "24", true],
  ["Median time to completion", "1h 14m", true],
];

test("several factories: the top bar has the numbers of all, and each card its own, from one request", async () => {
  const { ask } = await open("one-of-each");
  expect(numbersIn(bar())).toEqual(TOTAL);
  expect(cardGroups()).toHaveLength(3);
  expect(numbersIn(card("storefront"))).toEqual([
    ["Cost per merged PR", "≥ $4.12", true],
    ["Shipped", "9", true],
    ["Median time to completion", "1h 14m", true],
  ]);
  expect(numbersIn(card("docs-site"))[1]).toEqual(["Shipped", "8", true]);
  const asked = ask.mock.calls.filter(([path]) => path === "/api/headlines");
  expect(asked).toHaveLength(1);
});

test("one factory: the numbers are in the top bar only, and nothing tells factories apart", async () => {
  await open("one-factory-waits");
  expect(numbersIn(bar())).toHaveLength(3);
  expect(cardGroups()).toEqual([]);
  const list = screen.getByRole("list", { name: "What waits on you" });
  expect(within(list).getAllByRole("link")).toHaveLength(3);
  expect(list.textContent).not.toMatch(/storefront|docs-site|release-train/);
  expect(main()).not.toContain("across every factory");
  expect(main()).toContain("Your factory and its runner.");
  const heading = screen.getByRole("heading", { name: "Factory" });
  expect(heading.parentElement?.textContent).toBe("Factory");
});

test.each(["cannot-be-shown", "files-do-not-validate", "cannot-run"])(
  "a second factory that cannot work makes several: %s",
  async (state) => {
    await open(state);
    expect(main()).toContain("Every factory and the runner they share.");
    expect(main()).toContain("across every factory");
    expect(screen.getByRole("heading", { name: "Factories" })).toBeTruthy();
    expect(main()).toContain("2 registered");
    // One that cannot be shown has no card, and so no numbers of its own.
    expect(cardGroups()).toHaveLength(state === "cannot-be-shown" ? 1 : 2);
  },
);

test("with a second factory registered the rows say whose each is", async () => {
  const one = BENCH.get("one-factory-waits")?.overview;
  if (one === undefined) throw new Error("no such state");
  const factories = [...one.factories, madeUpCard("docs-site", 1)];
  await open("one-factory-waits", { overview: { ...one, factories } });
  const list = screen.getByRole("list", { name: "What waits on you" });
  expect(list.textContent).toContain("storefront·");
  expect(main()).toContain("across every factory");
});

test("one factory: a task that looks finished does not name it either", async () => {
  const several = BENCH.get("looks-finished")?.overview;
  if (several === undefined) throw new Error("no such state");
  const factories = several.factories.slice(0, 1);
  await open("looks-finished", {
    overview: { ...several, factories, problems: [] },
  });
  expect(main()).toMatch(/has 98% of its lines · 3d/);
});

test("nothing merged: the cost says so, and shipped is 0", async () => {
  await open("none-merged");
  const none = [
    ["Cost per merged PR", "none merged", false],
    ["Shipped", "0", true],
    ["Median time to completion", "none completed", false],
  ];
  expect(numbersIn(bar())).toEqual(none);
  expect(numbersIn(card("docs-site"))).toEqual(none);
});

test("a cost or a time that nobody recorded is not one of nothing", async () => {
  const overview = madeUpOverview({ factories: [madeUpCard("storefront", 0)] });
  const numbers = madeUpNumbers(2);
  const answer = {
    ...madeUpHeadlines(overview),
    total: {
      ...numbers,
      mergedCost: { ...numbers.mergedCost, each: null },
      medianMs: null,
    },
  };
  await open("one-factory", {
    answers: new Map([["/api/headlines", answer]]),
  });
  expect(numbersIn(bar()).map(([, value]) => value)).toEqual([
    "not recorded",
    "2",
    "not recorded",
  ]);
});

test("while the numbers are awaited the rest is there, and each has its place", async () => {
  await open("numbers-awaited");
  expect(main()).toContain("Nothing waiting on you");
  const awaited = [
    ["Cost per merged PR", undefined, false],
    ["Shipped", undefined, false],
    ["Median time to completion", undefined, false],
  ];
  expect(numbersIn(bar())).toEqual(awaited);
  expect(numbersIn(card("storefront"))).toEqual(awaited);
  const group = within(bar()).getByRole("group", { name: "The last 30 days" });
  expect(group.getAttribute("aria-busy")).toBe("true");
});

test("an answer that cannot be read is said to be not available", async () => {
  await open("numbers-not-available");
  await pass(3000);
  for (const place of [bar(), card("storefront")])
    expect(numbersIn(place).map(([, value]) => value)).toEqual([
      "not available",
      "not available",
      "not available",
    ]);
});

test("where no factory can be read, the top bar says that the numbers cannot be read", async () => {
  const overview = madeUpOverview({ factories: [madeUpCard("storefront", 0)] });
  const answer = {
    ...madeUpHeadlines(overview),
    total: null,
    factories: [],
    notRead: 1,
  };
  await open("one-factory", {
    answers: new Map([["/api/headlines", answer]]),
  });
  expect(numbersIn(bar()).map(([, value]) => value)).toEqual([
    "not available",
    "not available",
    "not available",
  ]);
  fireEvent.click(within(bar()).getByRole("button", { name: /^Shipped/ }));
  await pass();
  expect(screen.getByRole("tooltip").textContent).toContain(
    "The numbers of the last 30 days cannot be read.",
  );
});

test("where no factory is registered the frame says so, and there are no numbers", async () => {
  await open("no-factory");
  expect(main()).toContain("No factory is registered on this machine");
  expect(numbersIn(bar())).toEqual([]);
});

test("a press says what a number counts, why it is the least, and what is not in it", async () => {
  await open("cannot-be-shown");
  fireEvent.click(
    within(bar()).getByRole("button", { name: /^Cost per merged PR/ }),
  );
  await pass();
  const said = screen.getByRole("tooltip").textContent;
  expect(said).toContain("What the turns of the merged tasks cost");
  expect(said).toContain("it is the least it can be");
  expect(said).toContain("1 factory cannot be read and is not counted.");
});

test("a page that has nothing in the top bar has none of it there", async () => {
  const server = seededServer("tasks/one-of-each");
  if (server === undefined) throw new Error("no such state");
  render(<Shell services={server.services} />);
  await pass();
  expect(within(bar()).queryAllByRole("group")).toEqual([]);
});
