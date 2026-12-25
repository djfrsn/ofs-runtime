/** What the form that plans a benchmark run says and does, in the frame over its made-up server. */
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
  const server = seededServer(`benchmarks/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./benchmarks.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const text = () => main().textContent ?? "";
const command = () => main().querySelector(".kit-command-text")?.textContent;
const box = (name: RegExp) => within(main()).getByRole("checkbox", { name });

test("the suite's Run leads to the form", async () => {
  await open("runs");
  expect(within(main()).getByRole("link", { name: "Run" })).toHaveProperty(
    "pathname",
    "/storefront-00000001/benchmarks/checkout/new",
  );
});

test("the form has the suite's tasks and configurations, all taken, and what earlier trials say the plan comes to", async () => {
  await open("new-run");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "New benchmark run",
  );
  expect(text()).toContain("4 of 4 selected · pinned to commits");
  expect(text()).toContain("3 of 3 selected");
  expect(text()).toContain("trials12");
  expect(text()).toContain("on this machine~55m");
  expect(text()).toContain("Cost≥ $2.52 local estimate");
  expect(text()).toContain("Formula4 tasks × 3 configs × 1");
  expect(command()).toBe(
    "ofs bench checkout --factory storefront-00000001 --trials 1",
  );
  expect(document.title).toContain("New run");
});

test("what is taken and how many trials change the estimate and the command", async () => {
  await open("new-run");
  fireEvent.click(box(/^fast/));
  fireEvent.click(
    within(main()).getByRole("button", { name: "One more: Trials per task" }),
  );
  expect(text()).toContain("trials16");
  expect(text()).toContain("Formula4 tasks × 2 configs × 2");
  expect(text()).toContain("Cost≥ $4.08 local estimate");
  expect(command()).toBe(
    "ofs bench checkout --factory storefront-00000001 --configuration high-quality --configuration balanced --trials 2",
  );
  // Clear takes every task away: nothing to run, and no command for it.
  const [clear] = within(main()).getAllByRole("button", { name: "Clear" });
  if (clear === undefined) throw new Error("no Clear");
  fireEvent.click(clear);
  expect(text()).toContain("0 of 4 selected");
  expect(text()).toContain("trials0");
  expect(text()).toContain("Pick at least one task and one configuration.");
  expect(command()).toBeUndefined();
});

test("the page queues nothing: the button is off and says so, and no act is sent", async () => {
  const server = await open("new-run");
  const queue = within(main()).getByRole("button", {
    name: /Queue benchmark run/,
  });
  expect(queue.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(queue);
  await pass();
  expect(server.sent).toEqual([]);
  expect(text()).toContain("A run cannot be queued from the page yet.");
});

test("what never ran has no estimate, in words, and no figure in its place", async () => {
  await open("new-run-no-estimate");
  expect(text()).toContain("CostNo estimate");
  expect(text()).toContain("no time estimate—");
  expect(text()).toContain("this suite has not run on this machine");
  cleanup();
  await open("new-run-partly");
  expect(text()).toContain("Cost≥ $0.31 local estimate");
  expect(text()).toContain("leaves out 11 of 12 pairs");
  expect(text()).toContain("No estimate of the time: 8 pairs have not run");
});

test("a suite the factory does not declare has nothing to plan", async () => {
  await open("new-run-no-suite");
  expect(text()).toContain("This factory declares no suite checkout");
});
