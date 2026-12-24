/** What the tasks of every factory say, in the frame over the made-up server; the look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { madeUpId } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

const HOME = madeUpId("storefront", 0);
const DOCS = madeUpId("docs-site", 1);

beforeEach(() => {
  vi.useFakeTimers();
  // The test DOM lays nothing out: the page is given a height here, and each row its own.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(47);
  document.documentElement.style.setProperty("--ofs-size-long-row", "47px");
  document.documentElement.style.setProperty("--ofs-size-long-row-gap", "2px");
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The page in that state, and every address the server was asked for. */
async function open(state: string) {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  const asked: string[] = [];
  render(
    <Shell
      services={{
        ...services,
        ask: (path, ...rest) => {
          asked.push(path);
          return services.ask(path, ...rest);
        },
      }}
    />,
  );
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./all-tasks.tsx"));
  await act(() => import("../dashboard/dashboard.tsx"));
  await pass();
  return { asked, at: () => services.addresses.current() };
}

const rows = () =>
  within(screen.getByRole("list", { name: "Tasks" })).getAllByRole("link");
const leadsTo = () => [
  ...new Set(rows().map((row) => row.getAttribute("href")?.split("/")[1])),
];

test("the tasks of every factory are one list, asked for without a factory, each row leading into its own factory", async () => {
  const { asked } = await open("all-tasks/many-factories");
  expect(leadsTo()).toHaveLength(6);
  // Asked again when the stream connects, as every page is; never factory by factory.
  const lists = asked.filter((path) => path.startsWith("/api/tasks"));
  expect(new Set(lists)).toEqual(new Set(["/api/tasks"]));
  const held = rows().find((row) => row.textContent?.includes("gift-message"));
  expect(held?.getAttribute("href")).toContain(`/${DOCS}/tasks/`);
  expect(screen.getByRole("main").textContent).toContain("docs-site");
});

test("one filter narrows the list to a factory, and the address keeps it", async () => {
  const { at } = await open("all-tasks/many-factories");
  fireEvent.click(screen.getByRole("button", { name: /^Factory/ }));
  await pass();
  fireEvent.click(screen.getByRole("menuitemradio", { name: "docs-site" }));
  await pass();
  expect(leadsTo()).toEqual([DOCS]);
  expect(at()).toBe(`/${HOME}/all-tasks?factory=${DOCS}`);
});

test("the search looks through the names of the factories", async () => {
  await open("all-tasks/many-factories");
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "docs-site" },
  });
  await pass();
  expect(leadsTo()).toEqual([DOCS]);
});

test("a factory that cannot be read is named with the reason, and hides no other", async () => {
  await open("all-tasks/one-unreadable");
  expect(leadsTo()).toEqual([HOME, DOCS]);
  screen.getByText("1 factory can't be shown");
  screen.getByText(/^billing: its state was written by a newer version/);
});

test("two factories of one name are told apart by their ids", async () => {
  await open("all-tasks/long-names");
  const main = screen.getByRole("main");
  for (const at of [0, 2])
    expect(main.textContent).toContain(
      `storefront (${madeUpId("storefront", at)})`,
    );
});

test("the Dashboard leads there and back, and the sidebar marks the Dashboard on both", async () => {
  const { at } = await open("dashboard/six-factories");
  fireEvent.click(screen.getByRole("link", { name: "All tasks" }));
  await pass();
  expect(at()).toBe(`/${HOME}/all-tasks`);
  expect(
    document.querySelectorAll('.shell-sidebar [aria-current="page"]'),
  ).toHaveLength(1);
  const [side, back] = screen.getAllByRole("link", { name: "Dashboard" });
  expect(side?.getAttribute("aria-current")).toBe("page");
  if (back === undefined) throw new Error("no way back");
  fireEvent.click(back);
  await pass();
  expect(at()).toBe(`/${HOME}/dashboard`);
});

test("the window's title counts the gates of every factory, and says nothing when none waits", async () => {
  await open("all-tasks/many-factories");
  // Two wait in one factory and one in another, as the sidebar says; two tasks failed.
  expect(document.title).toBe("(3) Tasks · ofs control room");
  cleanup();
  await open("all-tasks/nothing-waiting");
  expect(document.title).toBe("Tasks · ofs control room");
});
