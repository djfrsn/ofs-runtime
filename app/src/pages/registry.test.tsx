/** A page is added by one entry of the registry and one line of the made-up server's (`benches.ts`). */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useQuery } from "@tanstack/react-query";
import { PAGES } from "../shell/address.ts";
import { seededServer } from "../shell/seed.ts";
import { useServices } from "../shell/services.ts";
import { Shell } from "../shell/shell.tsx";
import type { PageBench } from "./bench.ts";
import * as benches from "./benches.ts";
import { BUILT_PAGES, type PageEntry, type PageProps } from "./registry.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SHOP = "storefront-00000001";
const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));
const words = () => screen.getByRole("main").textContent;

/** A page of a later task: it says where the reader is and what its own read answered. */
function Page({ factory, task, event }: PageProps) {
  const { ask } = useServices();
  const { data } = useQuery({
    queryKey: ["made-up"],
    queryFn: async () => (await ask("/api/made-up?of=1")).text(),
  });
  return <p>{`At ${factory}, ${task}, ${event}: ${data}`}</p>;
}

const BENCH: PageBench = new Map([
  [
    "plain",
    { name: "Plain", answers: new Map([["/api/made-up?of=1", { made: 1 }]]) },
  ],
]);

async function open(address: string, pages: readonly PageEntry[]) {
  const server = seededServer("tasks/plain", { tasks: BENCH });
  if (server === undefined) throw new Error("no such state");
  server.services.addresses.replace(address);
  render(<Shell services={server.services} pages={pages} />);
  await pass();
}

test("a page that is given one entry is drawn at its address, with what the address names", async () => {
  await open(`/${SHOP}/tasks/t-1/events/7`, [
    { id: "tasks", load: async () => ({ Page }) },
  ]);
  expect(words()).toContain(`At ${SHOP}, t-1, 7: {"made":1}`);
  expect(words()).not.toContain("not built yet");
});

const Action = () => <button type="button">Add</button>;

test("a page may have a line under its title and a part beside it", async () => {
  await open(`/${SHOP}/tasks`, [
    { id: "tasks", load: async () => ({ Page, about: "Every task", Action }) },
  ]);
  expect(screen.getByText("Every task")).toBeTruthy();
  const button = screen.getByRole("button", { name: "Add" });
  const head = button.parentElement;
  expect(head?.contains(screen.getByRole("heading", { level: 1 }))).toBe(true);
});

test("a page's code is loaded when the page is opened, and once", async () => {
  const load = vi.fn(async () => ({ Page }));
  await open(`/${SHOP}/inbox`, [{ id: "tasks", load }]);
  expect(load).not.toHaveBeenCalled();
  const follow = (name: RegExp) => {
    fireEvent.click(screen.getByRole("link", { name }));
    return pass();
  };
  // The sidebar's link of the factory leads to its tasks, and the Dashboard's away from them.
  await follow(/^storefront/);
  await follow(/^Dashboard/);
  await follow(/^storefront/);
  expect(words()).toContain(`At ${SHOP}`);
  expect(load).toHaveBeenCalledTimes(1);
});

test("a page whose code cannot be loaded says so, and what to do", async () => {
  await open(`/${SHOP}/tasks`, [
    { id: "tasks", load: () => Promise.reject(new Error("no such file")) },
  ]);
  await pass(3000);
  expect(words()).toContain("This page could not be loaded");
});

test.each(PAGES)(
  "without an entry %s says that it is not built yet",
  async (page) => {
    await open(`/${SHOP}/${page}`, []);
    expect(words()).toContain("not built yet");
  },
);

test("a state is opened at its page, or deeper where it says so", () => {
  const states: PageBench = new Map([
    ["list", { name: "List" }],
    ["one", { name: "One", at: "tasks/t-1" }],
  ]);
  const opened = (state: string) =>
    seededServer(`tasks/${state}`, {
      tasks: states,
    })?.services.addresses.current();
  expect(opened("list")).toBe(`/${SHOP}/tasks`);
  expect(opened("one")).toBe(`/${SHOP}/tasks/t-1`);
});

test("each page that is built has one entry, and states on the workbench", () => {
  // The page of one task goes by that word: it has the id of its list.
  const ids = BUILT_PAGES.map(({ id, of }) => of ?? id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(Object.keys(benches).toSorted()).toEqual(ids.toSorted());
});

test("the page area names no page", () => {
  const source = readFileSync(join("src", "shell", "page.tsx"), "utf8");
  for (const page of PAGES) expect(source).not.toMatch(`"${page}"`);
});
