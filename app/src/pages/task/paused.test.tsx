// @module-tag ordinary
/** A task that was running when its runner was stopped, on its own page, and when one is back. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { PAUSED } from "../../data/doing.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { answer, RUNNING, taskPath } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens a state; `since` holds what the server answers in place of its own. */
async function open(state: string, search = "") {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const since = new Map<string, () => object>();
  const { ask, addresses } = server.services;
  if (search !== "") addresses.go(`${addresses.current()}${search}`);
  const services = {
    ...server.services,
    ask: async (path: string) => {
      const said = since.get(path);
      return said === undefined ? ask(path) : Response.json(said());
    },
  };
  render(<Shell services={services} />);
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  return since;
}

const main = () => screen.getByRole("main");
const row = () => main().querySelector<HTMLElement>(".ofs-stage-row");
const isMoving = () =>
  main().querySelector(".kit-state-mark[data-live], .ofs-stage-live") !== null;
const strip = () => screen.queryByRole("region", { name: "Runner stopped" });

test("it is paused, nothing of it counts, and its page offers to start the runner", async () => {
  await open("paused");
  const marks = main().querySelector<HTMLElement>(".ofs-record-page-marks");
  if (marks === null) throw new Error("no line under the title");
  const state = within(marks).getByText(/^Paused/);
  expect(state.closest("[title]")?.getAttribute("title")).toBe(PAUSED.detail);
  expect(row()?.textContent).toContain("Paused");
  expect(main().textContent).not.toMatch(/Running|Agent working/);
  expect(isMoving()).toBe(false);
  const bar = strip();
  if (bar === null) throw new Error("no strip");
  within(bar).getByRole("button", { name: "Start runner" });
  const before = main().textContent;
  await pass(50_000);
  expect(main().textContent).toBe(before);
});

test("the page of its stage says the same, and no clock of it goes on", async () => {
  await open("paused", "?stage=3");
  expect(main().textContent).toContain("Paused");
  expect(main().textContent).not.toContain("Running");
  const before = main().textContent;
  await pass(50_000);
  expect(main().textContent).toBe(before);
});

/** The server's answer to what a running task does at the moment. */
const saysNow = (doing: typeof RUNNING.doing) => () => ({
  now: new Date(Date.now()).toISOString(),
  status: "running",
  doing,
});

test("it runs again when the server says so, without the page being opened anew, and pauses likewise", async () => {
  const since = await open("paused");
  const { doing } = RUNNING;
  since.set("/api/task/t-paused1/now", saysNow(doing));
  since.set(taskPath("t-paused1"), () => ({
    ...answer({ ...RUNNING, id: "t-paused1" }),
    now: minutesAgo(0),
  }));
  await pass(12_000);
  expect(strip()).toBeNull();
  expect(row()?.textContent).toContain("Agent working");
  since.set("/api/task/t-paused1/now", saysNow({ kind: "offline" }));
  await pass(12_000);
  expect(strip()).not.toBeNull();
  expect(row()?.textContent).toContain("Paused");
  expect(isMoving()).toBe(false);
});

test("a task that waits for a person keeps its state without a runner, and has no such strip", async () => {
  await open("answer-no-runner");
  expect(strip()).toBeNull();
  expect(main().textContent).not.toContain("Paused");
});

test("a turn of a stage whose runner is stopped does not go on either", async () => {
  const since = await open("visit-running");
  expect(main().textContent).toContain("3 turns so far");
  since.set("/api/task/t-depth2/now", saysNow({ kind: "offline" }));
  await pass(12_000);
  expect(main().textContent).not.toContain("so far");
  expect(main().querySelector(".ofs-visit-head")?.textContent).toContain(
    "Paused",
  );
});

test("its worker is not said to work in the box of a message, also where that was read before", async () => {
  const since = await open("running");
  expect(main().textContent).toContain("Working now");
  since.set(`/api/task/${RUNNING.id}/now`, saysNow({ kind: "offline" }));
  await pass(12_000);
  expect(strip()).not.toBeNull();
  expect(main().textContent).not.toContain("Working now");
  expect(main().textContent).toMatch(/Worked .*ago|Worked just now/);
  expect(main().querySelector(".kit-live")).toBeNull();
});
