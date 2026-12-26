// @module-tag ordinary
/**
 * The three numbers in the top bar of a factory's pages: whose they are, what stands there without
 * a number, that the page's own answer comes first, and the way to the page beside them. Where they
 * stand and that nothing moves: `test/browser/next/factory-numbers.test.ts`.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { BUILT_PAGES } from "../pages/registry.ts";
import { type SeededServer, seededServer } from "./seed.ts";
import { Shell } from "./shell.tsx";

// The code of the pages comes in real time, which the made-up clock does not wait for.
beforeAll(
  async () => void (await Promise.all(BUILT_PAGES.map((one) => one.load()))),
);
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const turn = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** What React draws at the end of one turn asks for more in the next. */
async function pass(ms = 1500): Promise<void> {
  await turn(ms);
  await turn(200);
  await turn(200);
}

const HEADLINES = "/api/headlines";

/** The shell at an address, and what it asked its server, in order. */
async function open(
  state: string,
  at?: string,
  answers: (path: string) => Promise<Response> | undefined = () => undefined,
) {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  if (at !== undefined) services.addresses.replace(at);
  const asked: string[] = [];
  const ask = async (path: string) => {
    asked.push(path);
    return answers(path) ?? services.ask(path);
  };
  render(<Shell services={{ ...services, ask }} />);
  await pass();
  return {
    ...server,
    /** How often the numbers were asked for so far. */
    times: () => asked.filter((path) => path === HEADLINES).length,
  };
}

const go = async ({ services }: SeededServer, address: string) => {
  act(() => services.addresses.go(address));
  await pass();
};

const bar = () => within(screen.getByRole("banner"));

/** The numbers in the bar: what each says, and whether it has a line. */
const numbers = () =>
  bar()
    .queryAllByRole("button")
    .filter((one) => one.classList.contains("ofs-trend-number"))
    .map((one) => [
      one.querySelector(".ofs-trend-number-value")?.textContent,
      within(one).queryByRole("img", { hidden: true }) !== null,
    ]);

const steps = () =>
  bar()
    .getAllByRole("listitem")
    .map((one) => one.textContent);

const SHOP = "/storefront-00000001";
const DOCS = "/docs-site-00000002";

const OF_SHOP = [
  ["≥ $4.12", true],
  ["9", true],
  ["1h 14m", true],
];

test.each([
  "new-task",
  "tasks",
  "tasks/t-1",
  "inbox",
  "blueprint",
  "workers",
  "automations",
  "scorers",
  "improvement",
  "benchmarks",
  "metrics",
  "definition",
  "settings",
])("the page %s of a factory has its three numbers", async (page) => {
  await open("live", `${SHOP}/${page}`);
  expect(numbers()).toEqual(OF_SHOP);
});

test("from one factory to another the numbers are the other's, on the Dashboard those of all, by one request", async () => {
  const server = await open("live");
  expect(numbers()).toEqual(OF_SHOP);
  await go(server, `${DOCS}/tasks`);
  expect(numbers()).toEqual([
    ["≥ $4.07", true],
    ["8", true],
    ["1h 14m", true],
  ]);
  await go(server, `${DOCS}/dashboard`);
  expect(numbers()).toEqual([
    ["≥ $4.87", true],
    ["24", true],
    ["1h 14m", true],
  ]);
  await go(server, `${DOCS}/all-tasks`);
  expect(numbers()).toEqual([]);
  expect(server.times()).toBe(1);
});

const NOT_AVAILABLE = ["not available", false];

test("without a number each place says why, and none has a line", async () => {
  await open("nothing-finished");
  expect(numbers()).toEqual([
    ["none merged", false],
    ["0", false],
    ["none completed", false],
  ]);
  cleanup();
  await open("numbers-not-available");
  // The page asks once more before it says so.
  await pass();
  expect(numbers()).toEqual([NOT_AVAILABLE, NOT_AVAILABLE, NOT_AVAILABLE]);
});

test("a factory that cannot be read says so for its numbers, beside one that can", async () => {
  // The fifth factory of the state is one whose records cannot be read.
  const server = await open("problem-states");
  expect(numbers()).toEqual(OF_SHOP);
  await go(server, "/support-desk-00000005/tasks");
  expect(steps()[0]).toBe("support-desk");
  expect(numbers()).toEqual([NOT_AVAILABLE, NOT_AVAILABLE, NOT_AVAILABLE]);
});

test("they are asked for after the page has its own answer", async () => {
  const waiting: ((answer: Response) => void)[] = [];
  const slow = new Promise<Response>((resolve) => waiting.push(resolve));
  const server = await open("live", `${SHOP}/tasks`, (path) =>
    path.startsWith("/api/tasks") ? slow : undefined,
  );
  expect(numbers()).toHaveLength(3);
  expect(server.times()).toBe(0);
  waiting[0]?.(new Response("{}", { status: 404 }));
  await pass();
  expect(server.times()).toBe(1);
});

test("while they are awaited the page has its content, and each number its place", async () => {
  await open("numbers-awaited", `${SHOP}/definition`);
  expect(screen.getByRole("main").textContent).not.toContain("Loading");
  expect(numbers()).toEqual([
    [undefined, false],
    [undefined, false],
    [undefined, false],
  ]);
  expect(bar().getByRole("group").getAttribute("aria-busy")).toBe("true");
});

test("an open page asks again every minute, and not at every event", async () => {
  const { times, openGates } = await open("live");
  expect(times()).toBe(1);
  // A gate opens: an event of a task that did not end.
  act(() => openGates(1));
  await pass();
  expect(times()).toBe(1);
  await pass(60_000);
  expect(times()).toBe(2);
});

/** The test DOM lays nothing out: every text is wider than its place, or not. */
const cut = (more: number) => {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(
    200 + more,
  );
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
};

test("the way to a task does not name the factory, and a title that is cut is whole at the focus and under the pointer", async () => {
  cut(100);
  await open("live", `${SHOP}/tasks/t-recent0`);
  const last = () => bar().getAllByRole("listitem").at(-1);
  expect(steps()).not.toContain("storefront");
  const title = last()?.querySelector<HTMLElement>("span");
  expect(title?.textContent).toBe("checkout-limits");
  expect(title?.tabIndex).toBe(0);
  act(() => title?.focus());
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("checkout-limits");
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(screen.queryByRole("tooltip")).toBeNull();
});

test("a title that is all there is no stop of the keyboard, and other pages name the factory", async () => {
  cut(0);
  const server = await open("live", `${SHOP}/tasks/t-recent0`);
  const last = bar().getAllByRole("listitem").at(-1);
  expect(last?.querySelector("span")?.hasAttribute("tabindex")).toBe(false);
  await go(server, `${SHOP}/tasks`);
  expect(steps()).toEqual(["storefront", "Tasks"]);
});
