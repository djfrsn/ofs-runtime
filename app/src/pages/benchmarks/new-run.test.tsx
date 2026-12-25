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
import { BENCH_START_PATH } from "../../../../src/app/act-bench.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { TASKS } from "./verdict-seed.ts";

const WIDE = window.innerWidth;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  window.innerWidth = WIDE;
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
const box = (name: RegExp) =>
  within(main()).getByRole<HTMLInputElement>("checkbox", { name });
const button = (name: string) =>
  within(main()).getByRole<HTMLButtonElement>("button", { name });
const nameField = () =>
  within(main()).getByRole<HTMLInputElement>("textbox", { name: "Run name" });
const commitField = () =>
  within(main()).getByRole<HTMLSelectElement>("combobox", {
    name: "Factory commit",
  });
const clearTasks = () => {
  const [clear] = within(main()).getAllByRole("button", { name: "Clear" });
  if (clear === undefined) throw new Error("no Clear");
  fireEvent.click(clear);
};

/** Fills in the form with something of its own. */
function fillIn() {
  fireEvent.change(nameField(), { target: { value: "two models" } });
  fireEvent.change(commitField(), { target: { value: "shorter-review" } });
  fireEvent.click(box(/^fast/));
  fireEvent.click(button("One more: Trials per task"));
}

/** The twenty tasks of the suite that passed every check, and one of the two that did not. */
const CHECKED = [
  ...TASKS.map(({ slug }) => slug).filter((_, at) => at !== 5),
  "print-label",
];

test("the suite's Run leads to the form", async () => {
  await open("runs");
  expect(within(main()).getByRole("link", { name: "Run" })).toHaveProperty(
    "pathname",
    "/storefront-00000001/benchmarks/checkout/new",
  );
});

test("before it queues, the form says how many trials the plan has and what earlier trials say it comes to", async () => {
  await open("new-run");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "New benchmark run",
  );
  expect(document.title).toContain("New run");
  expect(text()).toContain("4 of 4 chosen");
  expect(text()).toContain("3 of 3 chosen");
  expect(text()).toContain("Estimate≈ $7.56");
  expect(text()).toContain("Trials36");
  expect(text()).toContain("Run time, 4 side by side");
  expect(text()).toContain("A comparison has at least 20 tasks");
});

test("what is taken and how many trials change the estimate", async () => {
  await open("new-run");
  fireEvent.click(box(/^fast/));
  fireEvent.click(button("One more: Trials per task"));
  expect(text()).toContain("Trials32");
  expect(text()).toContain("Estimate≈ $8.16");
  clearTasks();
  expect(text()).toContain("0 of 4 chosen");
  expect(text()).toContain("Trials0");
  expect(text()).toContain("Pick at least one task and one configuration.");
  expect(button("Queue benchmark run").disabled).toBe(true);
});

test("what never ran has no estimate, in words, and no figure in its place", async () => {
  await open("new-run-no-estimate");
  expect(text()).toContain("EstimateNo estimate");
  expect(text()).toContain("This suite has not run on this machine");
  cleanup();
  await open("new-run-partly");
  expect(text()).toContain("Estimate≥ $0.93");
  expect(text()).toContain("leaves out 11 of 12 pairs");
  expect(text()).toContain("No estimate of the time: 8 pairs have not run");
});

test("a suite the factory does not declare has nothing to plan", async () => {
  await open("new-run-no-suite");
  expect(text()).toContain("This factory declares no suite checkout");
});

test("AC1: the run is queued once, with its name, commit, tasks, configurations and trials, and its page opens", async () => {
  const server = await open("new-run-twenty");
  expect(text()).toContain("20 of 22 chosen");
  fillIn();
  expect(text()).toContain(
    "The tasks and configurations below are those of the present files.",
  );
  fireEvent.click(within(main()).getByRole("radio", { name: /^Run now/ }));
  const queue = button("Queue benchmark run");
  fireEvent.click(queue);
  fireEvent.click(queue);
  await pass();
  expect(server.sent).toEqual([
    [
      BENCH_START_PATH,
      {
        factory: "storefront-00000001",
        suite: "checkout",
        name: "two models",
        branch: "shorter-review",
        configurations: ["high-quality", "balanced"],
        tasks: CHECKED,
        trials: 4,
        now: true,
      },
    ],
  ]);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "review-models",
  );
});

test("without a name and another commit neither is sent: the run has the suite's name and the present commit", async () => {
  const server = await open("new-run-twenty");
  expect(commitField().selectedOptions[0]?.textContent).toBe(
    "main @ b0b4634 (current)",
  );
  fireEvent.click(button("Queue benchmark run"));
  await pass();
  const [, body] = server.sent[0] ?? [];
  expect(body).not.toHaveProperty("name");
  expect(body).not.toHaveProperty("branch");
  expect(body).toHaveProperty("now", false);
});

test("AC2: why the runtime refuses a plan stands at the button, nothing filled in is lost, and it can be sent again", async () => {
  const server = await open("new-run-refused");
  fillIn();
  fireEvent.click(button("Queue benchmark run"));
  await pass();
  const said = within(main()).getByRole("alert");
  expect(said.textContent).toContain(
    "Not queued: the folder of storefront has changes that are in no commit",
  );
  expect(button("Queue benchmark run").parentElement?.contains(said)).toBe(
    true,
  );
  expect(nameField().value).toBe("two models");
  expect(commitField().value).toBe("shorter-review");
  expect(box(/^fast/).checked).toBe(false);
  expect(box(/^high-quality/).checked).toBe(true);
  expect(text()).toContain("20 of 22 chosen");
  expect(text()).toContain("Trials160");
  fireEvent.click(button("Queue benchmark run"));
  await pass();
  expect(server.sent).toHaveLength(2);
});

test("AC3: a task that did not pass every check cannot be chosen, by hand or by Select all, and says why", async () => {
  await open("new-run-twenty");
  const off = box(/^Check the postcode before the payment step/);
  expect(off.disabled).toBe(true);
  expect(off.checked).toBe(false);
  expect(text()).toContain("faults: 2 of 4 faults were not noticed");
  expect(text()).toContain("2 did not pass every check and cannot be chosen");
  clearTasks();
  expect(text()).toContain("0 of 22 chosen");
  fireEvent.click(button("Select all"));
  expect(text()).toContain("20 of 22 chosen");
  expect(off.checked).toBe(false);
});

test("AC7: who is not a person has no button that queues, is told why, and has the command for a person", async () => {
  const server = await open("new-run-delegate");
  expect(
    within(main()).queryByRole("button", { name: /Queue benchmark run/ }),
  ).toBeNull();
  expect(text()).toContain("foreman-bot is a delegate, and only a person");
  expect(command()).toMatch(
    /^ofs bench checkout --factory storefront-00000001 --task push-opt-in/,
  );
  expect(server.sent).toEqual([]);
});

test("AC10: at the width of a phone every control of the form is there and takes the focus", async () => {
  window.innerWidth = 390;
  const server = await open("new-run-twenty");
  for (const control of [
    nameField(),
    commitField(),
    box(/^Ask for push notifications once/),
    box(/^fast/),
    button("One more: Trials per task"),
    within(main()).getByRole("radio", { name: /^Run now/ }),
    button("Queue benchmark run"),
  ]) {
    control.focus();
    expect(document.activeElement).toBe(control);
  }
  fireEvent.click(button("Queue benchmark run"));
  await pass();
  expect(server.sent).toHaveLength(1);
});
