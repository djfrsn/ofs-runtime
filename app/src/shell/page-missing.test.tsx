/** A page whose code cannot be fetched: when the tab loads itself again, and what it says when not. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PageEntry } from "../pages/registry.ts";
import { seededServer } from "./seed.ts";
import type { Services } from "./services.ts";
import { Shell } from "./shell.tsx";

const reload = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(window.location, "reload").mockImplementation(reload);
});
afterEach(() => {
  cleanup();
  reload.mockReset();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));
const main = () => screen.getByRole("main");

const load = vi.fn<PageEntry["load"]>();
const PAGES: readonly PageEntry[] = [{ id: "tasks", load }];
const gone = () => Promise.reject(new Error("no such file"));

/** The build a server has now; one that is away does not answer. */
const server = { build: "app-1", away: false };

/** What the browser keeps for a tab, also when it is loaded again. */
function tabStorage() {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
}

/** Opens Tasks in a tab; the same `openSession` is the same tab, loaded again. */
async function open(openSession: Services["openSession"]) {
  cleanup();
  const seeded = seededServer("live");
  if (seeded === undefined) throw new Error("no such state");
  const ask: Services["ask"] = async (path) => {
    if (path !== "/") return seeded.services.ask(path);
    if (server.away) throw new TypeError("Failed to fetch");
    return new Response(
      `<script type="module" src="/assets/${server.build}.js"></script>`,
    );
  };
  render(
    <Shell services={{ ...seeded.services, ask, openSession }} pages={PAGES} />,
  );
  await pass();
}

beforeEach(() => {
  server.build = "app-1";
  server.away = false;
  load.mockReset().mockImplementation(gone);
});

/** The screen that says a page cannot be loaded: its title, one sentence, and one button. */
function expectScreen(says: RegExp) {
  const area = within(main());
  expect(area.getByRole("heading", { level: 1 }).textContent).toBe("Tasks");
  const said = area.getByRole("alert").textContent ?? "";
  expect(said).toMatch(says);
  expect(said.match(/\./g)).toHaveLength(1);
  expect(area.getAllByRole("button").map((one) => one.textContent)).toEqual([
    "Reload",
  ]);
  expect(main().textContent).toBe(`Tasks${said}Reload`);
  expect(main().textContent).not.toMatch(/unavailable|ofs ui|start/i);
}

test("a server that answers makes the tab load again, once, and nothing is asked of the person", async () => {
  await open(tabStorage);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(main().textContent).toBe("TasksLoading the page");
  await pass(60_000);
  expect(reload).toHaveBeenCalledTimes(1);
});

test("a reload that does not help is not made again: the screen says so, with one button", async () => {
  const tab = tabStorage();
  await open(() => tab);
  expect(reload).toHaveBeenCalledTimes(1);
  await open(() => tab);
  await pass(60_000);
  expect(reload).toHaveBeenCalledTimes(1);
  expectScreen(/could not be loaded, and loading it again did not help/);
  fireEvent.click(screen.getByRole("button", { name: "Reload" }));
  expect(reload).toHaveBeenCalledTimes(2);
});

test("a build that comes after the one that did not help is tried too", async () => {
  const tab = tabStorage();
  await open(() => tab);
  await open(() => tab);
  server.build = "app-2";
  await pass(3000);
  expect(reload).toHaveBeenCalledTimes(2);
});

test("a page that opened may be missed again: the try before it no longer counts", async () => {
  const tab = tabStorage();
  await open(() => tab);
  load.mockResolvedValue({ Page: () => <p>Every task</p> });
  await open(() => tab);
  expect(main().textContent).toContain("Every task");
  load.mockImplementation(gone);
  await open(() => tab);
  expect(reload).toHaveBeenCalledTimes(2);
});

test("a server that is away is asked until it answers, also where a reload was made before", async () => {
  const tab = tabStorage();
  await open(() => tab);
  server.away = true;
  await open(() => tab);
  expectScreen(/does not answer right now/);
  await pass(10_000);
  expect(reload).toHaveBeenCalledTimes(1);
  server.away = false;
  await pass(3000);
  expect(reload).toHaveBeenCalledTimes(2);
});

test.each([
  ["the tab is seen again", () => document, "visibilitychange"],
  ["the network returns", () => window, "online"],
])("when %s the server is asked at once", async (_when, target, event) => {
  server.away = true;
  await open(tabStorage);
  // The network can only return where it was lost.
  act(() => void window.dispatchEvent(new Event("offline")));
  server.away = false;
  await act(async () => {
    target().dispatchEvent(new Event(event, { bubbles: true }));
    await vi.advanceTimersByTimeAsync(10);
  });
  expect(reload).toHaveBeenCalledTimes(1);
});

test("a browser that keeps nothing for the tab has no reload by itself, which might never end", async () => {
  await open(() => {
    throw new Error("storage is blocked");
  });
  await pass(60_000);
  expect(reload).not.toHaveBeenCalled();
  expectScreen(/^This page could not be loaded\.$/);
});
