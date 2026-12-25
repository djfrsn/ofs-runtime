/** A task opened from a list, while the server has not answered for its record yet. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Services } from "../../shell/services.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { BUILT_PAGES } from "../registry.ts";

beforeEach(() => {
  vi.useFakeTimers();
  // Wide enough for the sidebar with its Recents.
  window.innerWidth = 1280;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));
const where = () =>
  within(screen.getByRole("navigation", { name: "Where you are" }))
    .getAllByRole("listitem")
    .map((one) => one.textContent);

/** The shell of a state, whose server never answers for one task. */
function services(state: string, path?: string): Services {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { ask } = server.services;
  return {
    ...server.services,
    ask: (at) => (at === path ? new Promise(() => {}) : ask(at)),
  };
}

test("it goes by the name the list has, before its page's code is here and until its record is", async () => {
  const waiting: (() => void)[] = [];
  const code = new Promise<void>((go) => {
    waiting.push(go);
  });
  // The code of the task's page is held back, as on the first task that is opened.
  const pages = BUILT_PAGES.map((entry) =>
    entry.of === "task"
      ? { ...entry, load: () => code.then(() => entry.load()) }
      : entry,
  );
  render(
    <Shell services={services("live", "/api/task/t-recent1")} pages={pages} />,
  );
  await act(() =>
    Promise.all([import("../tasks/tasks.tsx"), import("./task.tsx")]),
  );
  await pass();
  fireEvent.click(screen.getByRole("link", { name: /^search-index/ }));
  // At once, in the bar, the heading and the window's title.
  expect(where().at(-1)).toBe("search-index");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "search-index",
  );
  await pass();
  expect(document.title).toContain("search-index");
  for (const arrive of waiting) arrive();
  await pass();
  expect(screen.getByRole("main").textContent).toContain("Loading the task");
  expect(where().slice(-2)).toEqual(["Tasks", "search-index"]);
  expect(document.body.textContent).not.toContain("t-recent1");
});

test("a task that only the Tasks page lists goes by its name there", async () => {
  const listed = services("tasks/one-of-each", "/api/task/t-queued");
  const { addresses } = listed;
  render(<Shell services={listed} />);
  await act(() =>
    Promise.all([import("../tasks/tasks.tsx"), import("./task.tsx")]),
  );
  await pass();
  act(() => addresses.go(`${addresses.current()}/t-queued`));
  await pass();
  expect(screen.getByRole("main").textContent).toContain("Loading the task");
  expect(where().slice(-2)).toEqual(["Tasks", "stock-alerts"]);
});

test("a task no list has goes by its id until then, and one with a record by its record", async () => {
  const unknown = services("task/loading");
  render(<Shell services={unknown} />);
  await act(() => import("./task.tsx"));
  await pass();
  expect(where().at(-1)).toBe("t-wait1");
  cleanup();
  render(<Shell services={services("task/named-loading")} />);
  await pass();
  expect(where().at(-1)).toBe("search-index");
});
