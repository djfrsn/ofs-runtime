/**
 * A page is added by its own folder: its entry (`page.ts`) and its states (`<page id>.bench.ts`)
 * are found there, and no list names it.
 */
import { readdirSync, readFileSync } from "node:fs";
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
import { switchExperimental } from "../shell/experimental.ts";
import { seededServer } from "../shell/seed.ts";
import { useServices } from "../shell/services.ts";
import { Shell } from "../shell/shell.tsx";
import type { PageBench } from "./bench.ts";
import { BENCHES } from "./benches.ts";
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
  switchExperimental(server.services.openStorage, true);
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

test("a page whose code cannot be loaded says so", async () => {
  await open(`/${SHOP}/tasks`, [
    { id: "tasks", load: () => Promise.reject(new Error("no such file")) },
  ]);
  await pass(3000);
  expect(words()).toContain("The control room does not answer");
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

/** The folders beside this file: each is a page. */
const FOLDERS = readdirSync(join("src", "pages"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map(({ name }) => name)
  .toSorted();

test("each folder is a page: its entry has the folder's name as its id, and it has states", () => {
  expect(FOLDERS.length).toBeGreaterThan(0);
  // The page of one task goes by that word: it has the id of its list.
  expect(BUILT_PAGES.map(({ id, of }) => of ?? id).toSorted()).toEqual(FOLDERS);
  expect(Object.keys(BENCHES)).toEqual(FOLDERS);
  for (const folder of FOLDERS) {
    const entry = readFileSync(join("src", "pages", folder, "page.ts"), "utf8");
    expect(entry, folder).toMatch(new RegExp(`\\b(id|of): "${folder}"`));
    // The entry is in the code every page starts with: all it may bring is the way to the page's.
    const imports = [...entry.matchAll(/^import (?!type )/gm)];
    expect(imports, `${folder}/page.ts imports only types`).toEqual([]);
  }
});

/**
 * Two branches that each add a page must not meet in a file. These once held a line for every
 * page; now each finds what the folders hold.
 */
const SHARED = [
  join("src", "pages", "registry.ts"),
  join("src", "pages", "benches.ts"),
  join("src", "pages", "bench.ts"),
  join("src", "workbench", "sections.ts"),
  join("src", "shell", "page.tsx"),
  join("src", "shell", "shell.bench.tsx"),
];

test.each(SHARED)("%s names no page and no file of one", (file) => {
  const source = readFileSync(file, "utf8").replaceAll(
    /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
    "",
  );
  const message = (what: string) =>
    `${file} ${what}. A page is registered by its own folder (page.ts, <page id>.bench.ts) and a section by its <component>.bench.tsx: see "Adding a page" in docs/design/language.md.`;
  for (const page of PAGES)
    expect(source, message(`names the page "${page}"`)).not.toMatch(
      `"${page}"`,
    );
  expect(source, message("imports a bench file or a page")).not.toMatch(
    /from "[^"]*(?:\.bench\.tsx?|\/pages\/[\w-]+\/[^"]*)"/,
  );
  expect(source, message("loads a page by name")).not.toMatch(/import\(\s*"/);
});
