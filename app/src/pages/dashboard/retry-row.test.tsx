/** A failed task retried from its row of the Inbox: what is sent, and when the row goes. */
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
  const server = seededServer(`dashboard/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./dashboard.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main").textContent;
const needs = () => screen.getByRole("list", { name: "What waits on you" });
const RETRY = { name: /^Retry\s?: search-index$/ };
const retry = () => within(needs()).queryByRole("button", RETRY);
const names = () =>
  [...needs().querySelectorAll(".ofs-title-text")].map(
    (name) => name.firstChild?.textContent,
  );

/** Clicks the retry of the failed row, with the pointer at the list as a click has it. */
async function clickRetry() {
  fireEvent.pointerEnter(needs());
  const button = retry();
  if (button === null) throw new Error("no row can be retried");
  fireEvent.click(button);
  await pass();
}

test("a person retries a failed task from its row, which leaves the Inbox though the pointer is there", async () => {
  const { sent } = await open("retry");
  expect(names()).toHaveLength(3);
  await clickRetry();
  expect(sent).toEqual([["/api/act/task/retry", { task: "t-fail31" }]]);
  expect(names()).toEqual([
    "Let a customer add a gift message",
    "checkout-limits",
  ]);
  expect(main()).not.toContain("when you move away");
});

test("the second click of a double click gives no second command", async () => {
  const { sent } = await open("retry");
  const button = within(needs()).getByRole("button", RETRY);
  fireEvent.click(button, { detail: 2 });
  await pass();
  expect(sent).toEqual([]);
});

test.each(["", "the network was down"])(
  "a delegate is asked once before the retry of a row, which goes with the note %j",
  async (note) => {
    const { sent } = await open("retry-delegate");
    await clickRetry();
    expect(sent).toEqual([]);
    const asked = within(
      screen.getByRole("dialog", { name: "Retry this task?" }),
    );
    fireEvent.change(asked.getByRole("textbox", { name: /^Note/ }), {
      target: { value: note },
    });
    fireEvent.click(asked.getByRole("button", { name: "Retry" }));
    await pass();
    const body = { task: "t-fail31", ...(note !== "" && { note }) };
    expect(sent).toEqual([["/api/act/task/retry", body]]);
    expect(names()).not.toContain("search-index");
  },
);

test("where the control room may not act, the row's retry says why and gives the command", async () => {
  const { sent } = await open("retry-read-only");
  await clickRetry();
  const popover = screen.getByRole("dialog", { name: "Retry the task" });
  expect(popover.textContent).toContain("was started with --read-only");
  expect(within(popover).getByText("ofs retry t-fail31").tagName).toBe("CODE");
  expect(sent).toEqual([]);
  expect(names()).toContain("search-index");
});

test("a retry somebody else was first with is said in a toast, and the row goes", async () => {
  await open("retry-too-late");
  await clickRetry();
  expect(document.body.textContent).toContain("The task was not retried");
  expect(names()).not.toContain("search-index");
});
