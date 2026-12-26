// @module-tag ordinary
/**
 * Pause, Stop and Resume on the page of a task, over the made-up server: when each is offered, what
 * is asked and sent, and what the page says of a paused task. The real server:
 * `test/app/act-task.test.ts` and `test/browser/next/act-task.test.ts`.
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
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main").textContent;
const button = (name: string) => screen.getByRole("button", { name });
/** Which of the three the page offers. */
const offered = () =>
  ["Pause", "Stop", "Resume"].filter(
    (name) => screen.queryByRole("button", { name }) !== null,
  );
const dialog = () => screen.getByRole("dialog");
async function give(name: string) {
  fireEvent.click(within(dialog()).getByRole("button", { name }));
  await pass();
}
async function press(name: string) {
  fireEvent.click(button(name));
  await pass();
}

test("a running task is paused with a note, and is then said to be pausing while its turn ends", async () => {
  const server = await open("pausable");
  expect(offered()).toEqual(["Pause", "Stop"]);
  await press("Pause");
  expect(dialog().textContent).toContain(
    "The agent's turn at Implement ends and is kept.",
  );
  expect(server.sent).toEqual([]);
  fireEvent.change(within(dialog()).getByRole("textbox", { name: /^Note/ }), {
    target: { value: "look first" },
  });
  await give("Pause");
  expect(server.sent).toEqual([
    ["/api/act/task/pause", { task: "t-run1", note: "look first" }],
  ]);
  expect(offered()).toEqual(["Stop", "Resume"]);
  expect(main()).toContain("Pausing");
  expect(main()).toContain("The agent's turn at Implement ends first.");
});

test("a stop asks once and says what is cut; the task is then paused and may be resumed", async () => {
  const server = await open("stoppable");
  await press("Stop");
  expect(dialog().textContent).toContain(
    "The agent's turn at Implement ends now and is not kept.",
  );
  await give("Not now");
  expect(server.sent).toEqual([]);
  await press("Stop");
  await give("Stop");
  expect(server.sent).toEqual([["/api/act/task/stop", { task: "t-run1" }]]);
  expect(offered()).toEqual(["Resume"]);
  expect(main()).toContain("Paused");
  expect(main()).toContain("Stopped by sam");
});

test("a stop of a command says that it is not run again by itself, before it is given", async () => {
  const server = await open("stoppable-command");
  await press("Stop");
  expect(dialog().textContent).toContain(
    "The command at Implement is stopped halfway and is not run again by itself",
  );
  expect(server.sent).toEqual([]);
  await give("Stop");
  expect(server.sent).toEqual([
    ["/api/act/task/stop", { task: "t-run1", cutCommand: true }],
  ]);
});

test("a paused task says who paused it and why, and one click resumes it", async () => {
  const server = await open("paused-by-hand");
  expect(offered()).toEqual(["Resume"]);
  const card = screen.getByRole("group", { name: "Paused" });
  expect(card.textContent).toContain("Paused by sam");
  expect(card.textContent).toContain("Wait for the new size of the index");
  await press("Resume");
  expect(server.sent).toEqual([["/api/act/task/resume", { task: "t-run1" }]]);
  expect(offered()).toEqual(["Pause", "Stop"]);
});

test("a delegate no rule gives it has the command to copy, with the reason", async () => {
  const server = await open("paused-by-hand-delegate");
  await press("Resume");
  expect(document.body.textContent).toContain("ofs resume t-run1");
  expect(document.body.textContent).toContain(
    'no rule of delegate "foreman-bot" gives it resume',
  );
  expect(server.sent).toEqual([]);
});

test("a task that has ended offers none of the three", async () => {
  await open("cancelled");
  expect(offered()).toEqual([]);
});
