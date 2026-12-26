// @module-tag ordinary
/** A time that a row promises is not said once it has passed, with no new answer of the server. */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { madeUpId } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { tasksPath } from "./reads.ts";
import { manyTasks } from "./seed.ts";

const FACTORY = madeUpId("storefront", 0);

beforeEach(() => {
  vi.useFakeTimers();
  // The test DOM lays nothing out: the list is given a height, and each row its own.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(49);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const text = () => screen.getByRole("main").textContent;
const promises = () => text().match(/Tries again/g)?.length ?? 0;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

test("AC7: a row stops promising a time when it passes, with no new answer of the server", async () => {
  const dues = ["2026-01-15T10:43:00.000Z", "2026-01-15T10:44:00.000Z"];
  const waits = { status: "waiting_retry", stage: "land" } as const;
  const answer = {
    now: "2026-01-15T10:42:00.000Z",
    tasks: manyTasks(2).map((task, at) =>
      Object.assign(task, waits, { retryDueAt: dues[at] }),
    ),
    factories: [{ id: FACTORY, name: "storefront" }],
    stages: ["land"],
    runtimeAlive: true,
    definitions: { rework: "How often a task was sent back." },
  };
  const answers = new Map<string, object>([[tasksPath(FACTORY), answer]]);
  const server = seededServer("tasks/live", {
    tasks: new Map([["live", { name: "Live", answers }]]),
  });
  if (server === undefined) throw new Error("no such state");
  render(<Shell services={server.services} />);
  await act(() => import("./tasks.tsx"));
  await pass(1000);
  expect(promises()).toBe(2);
  await pass(60_000);
  expect(promises()).toBe(1);
  await pass(60_000);
  expect(promises()).toBe(0);
  expect(text()).toContain("task-1");
  expect(text()).toContain("task-2");
});
