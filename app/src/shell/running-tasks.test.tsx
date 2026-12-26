// @module-tag ordinary
/** The list of running tasks behind their count on the Tasks row; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "./seed.ts";
import { runningIds } from "./seed-factories.ts";
import type { Services } from "./services.ts";
import { Shell } from "./shell.tsx";

const SHOP = "/storefront-00000001";

beforeEach(() => {
  vi.useFakeTimers();
  window.innerWidth = 1280;
  // The test DOM lays nothing out: the Tasks page draws the rows that a height has room for.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(9000);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(49);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(
  state: string,
  replaced: (services: Services) => Partial<Services> = () => ({}),
) {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  const services = { ...server.services, ...replaced(server.services) };
  render(<Shell services={services} />);
  await pass();
  return { ...server, services };
}

const row = () =>
  within(screen.getByRole("navigation", { name: "storefront" })).getByRole(
    "link",
    { name: /^Tasks/ },
  );
const count = () =>
  within(screen.getByRole("navigation", { name: "storefront" })).queryByRole(
    "button",
    { name: /running$/ },
  );
const list = () => screen.queryByRole("dialog", { name: "Running tasks" });
const links = () =>
  within(screen.getByRole("dialog", { name: "Running tasks" })).getAllByRole(
    "link",
  );
/** The rows alone: the last link leads to the page that lists them. */
const rows = () => links().slice(0, -1);
const titles = () =>
  rows().map(
    (link) => link.querySelector(".ofs-list-popover-words")?.textContent,
  );
const press = (key: string) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key });

async function openList() {
  const button = count();
  if (button === null) throw new Error("no task runs");
  act(() => button.focus());
  fireEvent.click(button);
  await pass();
}

const FIRST = "Keep more than one address for a buyer, Implement";
const THIRD = "Round prices the same way everywhere, Wait for ci";

test("the count opens the list of the running tasks, each with its title, stage and time, and leads to one", async () => {
  const { services } = await open("work");
  expect(list()).toBeNull();
  expect(count()?.textContent).toBe("3 running");
  await openList();
  expect(titles()).toEqual([
    FIRST,
    expect.stringMatching(/^Export orders as a spreadsheet for .*, Review$/),
    THIRD,
  ]);
  expect(
    rows().map((link) => [
      link.querySelector(".ofs-list-popover-end")?.textContent,
      link.getAttribute("href"),
      link.getAttribute("aria-current"),
    ]),
  ).toEqual([
    [", 7m", `${SHOP}/tasks/t-run1`, null],
    [", 14m", `${SHOP}/tasks/t-run2`, null],
    [", 21m", `${SHOP}/tasks/t-run3`, null],
  ]);
  const [, second] = rows();
  if (second) fireEvent.click(second);
  await pass();
  expect(services.addresses.current()).toBe(`${SHOP}/tasks/t-run2`);
  expect(list()).toBeNull();
  // Opened again on the page of that task, its row says that the reader is there.
  await openList();
  expect(rows().map((link) => link.getAttribute("aria-current"))).toEqual([
    null,
    "page",
    null,
  ]);
});

test("the rest of the row opens the Tasks page, and not the list", async () => {
  const { services } = await open("work");
  fireEvent.click(row());
  await pass();
  expect(services.addresses.current()).toBe(`${SHOP}/tasks`);
  expect(list()).toBeNull();
});

test("“All running” opens the tab Running, which lists as many tasks as the count says", async () => {
  const { services } = await open("work");
  await openList();
  const all = links().at(-1);
  expect(all?.textContent).toBe("All running");
  if (all) fireEvent.click(all);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("../pages/tasks/tasks.tsx"));
  await pass();
  expect(services.addresses.current()).toBe(`${SHOP}/tasks?status=running`);
  expect(list()).toBeNull();
  const main = within(screen.getByRole("main"));
  const tab = main.getByRole("tab", { name: /^Running/ });
  expect(tab.getAttribute("aria-selected")).toBe("true");
  // One of the three waits to run a command again: the tab lists it, and so does the count.
  const listed = main
    .getAllByRole("link")
    .flatMap(
      (link) =>
        /tasks\/(t-run\d+)$/.exec(link.getAttribute("href") ?? "")?.[1] ?? [],
    );
  expect(new Set(listed)).toEqual(new Set(runningIds(3)));
  expect(count()?.textContent).toBe(`${new Set(listed).size} running`);
});

test("the arrow keys move in the list, and Escape closes it with the focus back on the count", async () => {
  await open("work");
  await openList();
  const [one, two, three, all] = links();
  expect(document.activeElement).toBe(one);
  press("ArrowDown");
  expect(document.activeElement).toBe(two);
  press("ArrowUp");
  press("ArrowUp");
  expect(document.activeElement).toBe(all);
  press("ArrowDown");
  expect(document.activeElement).toBe(one);
  press("End");
  expect(document.activeElement).toBe(all);
  press("ArrowUp");
  expect(document.activeElement).toBe(three);
  press("Home");
  expect(document.activeElement).toBe(one);
  press("Escape");
  await pass();
  expect(list()).toBeNull();
  expect(document.activeElement).toBe(count());
});

test("an open list follows the tasks that start and end, and stays open with the focus in it", async () => {
  const { runTasks } = await open("work");
  await openList();
  press("ArrowDown");
  // One starts: it comes after the others, and none of them moves.
  act(() => runTasks(["t-run4", ...runningIds(3)]));
  await pass();
  expect(count()?.textContent).toBe("4 running");
  expect(rows().map((link) => link.getAttribute("href")?.slice(-6))).toEqual([
    "t-run1",
    "t-run2",
    "t-run3",
    "t-run4",
  ]);
  expect(document.activeElement).toBe(rows()[1]);
  // The one with the focus ends: the one that comes to its place has it.
  act(() => runTasks(["t-run1", "t-run3"]));
  await pass();
  expect(count()?.textContent).toBe("2 running");
  expect(titles()).toEqual([FIRST, THIRD]);
  expect(document.activeElement).toBe(rows()[1]);
  // The last ones end: there is no count to draw, and the list says so in its place.
  act(() => runTasks([]));
  await pass();
  expect(count()).toBeNull();
  expect(row().textContent).toBe("Tasks, 1 waiting on you");
  expect(list()?.textContent).toBe("No running tasksAll running");
  expect(document.activeElement).toBe(links()[0]);
  press("Escape");
  await pass();
  expect(list()).toBeNull();
  // The count is gone, so the row it stood on has the focus.
  expect(document.activeElement).toBe(row());
});

test("a list that cannot be read says so, and still leads to the page", async () => {
  await open("work", ({ ask }) => ({
    ask: async (path, ...rest) =>
      path.startsWith("/api/tasks")
        ? new Response("{}", { status: 500 })
        : ask(path, ...rest),
  }));
  await openList();
  await pass(30_000);
  expect(rows()).toEqual([]);
  expect(list()?.textContent).toContain("The server did not answer");
  expect(links()[0]?.getAttribute("href")).toBe(`${SHOP}/tasks?status=running`);
});
