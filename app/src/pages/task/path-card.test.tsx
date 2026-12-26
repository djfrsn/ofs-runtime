/**
 * "Stages" on the page of a task, over the made-up server: what it lists, and
 * what a press on a step does to the timeline. With a real page: `test/browser/next/task-path.test.ts`.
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
import { cardOf } from "../../kit/card.testing.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { openEarlier } from "./earlier.testing.ts";

const scrolled = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  scrolled.mockReset();
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
    this: Element,
  ) {
    scrolled(this.id);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await pass();
}

const card = () => screen.getByRole("region", { name: "Stages" });
const steps = () =>
  [...card().querySelectorAll(".ofs-path-step")].map(
    (step) => step.textContent,
  );
const step = (name: RegExp) => within(card()).getByRole("button", { name });
const press = async (button: HTMLElement) => {
  fireEvent.click(button);
  await pass();
};
const timeline = () =>
  screen.getByRole("list", { name: "What happened, stage by stage" });
/** What opens a row: a button in it, or the row itself where it is one of the runtime's. */
const opensFrom = (row: Element) => row.querySelector(".ofs-stage-fold") ?? row;
/** The rows of stages in the timeline, each with whether it stands open. */
const rows = () =>
  [...timeline().querySelectorAll(".ofs-stage-row, .ofs-body-row")].map(
    (row) =>
      `${row.querySelector(".ofs-stage-name, .ofs-body-name")?.textContent}${
        opensFrom(row)?.getAttribute("aria-expanded") === "true" ? " open" : ""
      }`,
  );

test("a completed task has the stages it went through, ×2 for a repeat, and none it never reached", async () => {
  await open("path-sent-back");
  expect(steps()).toEqual([
    "Plan: passed",
    "Implement×2, 2 times: passed",
    "Review×2, 2 times: passed",
    "Deliver: passed",
  ]);
});

test("a failed task's path ends at the step that failed, which has its own row", async () => {
  await open("path-failed");
  expect(steps().at(-1)).toBe("Note change: failed here");
  // The stage it failed in is open by itself.
  expect(rows()).toContain("Note change open");
});

test("more than four stages: the first, the current one, and a line for those between and one for those ahead", async () => {
  await open("path-scoping");
  // Nothing is between them here.
  expect(steps()).toEqual(["Plan: passed", "Scoping: is here"]);
  const rest = step(/^4 more stages/);
  expect(card().querySelector(".ofs-path-rest")?.textContent).toBe(
    "4 more stages ahead",
  );
  expect(rest.getAttribute("aria-expanded")).toBe("false");
  await press(rest);
  expect(steps()).toEqual([
    "Plan: passed",
    "Scoping: is here",
    "Implement: ahead",
    "Note change: ahead",
    "Review: ahead",
    "Deliver: ahead",
  ]);
  // A step the task has not been at has nothing to show, so it is no button.
  expect(
    within(card()).queryByRole("button", { name: /^Implement/ }),
  ).toBeNull();
});

test("a press on a step opens its stage in the timeline and goes to it, and a second closes it", async () => {
  await open("path-sent-back");
  const plan = step(/^Plan/);
  expect(plan.getAttribute("aria-expanded")).toBe("false");
  await press(plan);
  expect(plan.getAttribute("aria-expanded")).toBe("true");
  expect(rows()[0]).toBe("Plan open");
  expect(scrolled.mock.calls).toEqual([["visit-1"]]);
  expect(timeline().querySelector("#visit-1")).not.toBeNull();
  await press(plan);
  expect(plan.getAttribute("aria-expanded")).toBe("false");
  expect(rows()).not.toContain("Plan");
  // And back again, in its place.
  await press(plan);
  expect(rows()[0]).toBe("Plan open");
});

test("a stage visited twice has both visits opened, and its own row closes one of them", async () => {
  await open("path-sent-back");
  const implement = step(/^Implement/);
  await press(implement);
  expect(rows().filter((row) => row === "Implement open")).toHaveLength(2);
  const own = within(timeline()).getAllByRole("button", {
    name: /^Implement/,
    expanded: true,
  });
  await press(own[0] ?? implement);
  expect(rows().filter((row) => row === "Implement open")).toHaveLength(1);
  expect(implement.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(implement);
  await press(implement);
  expect(rows().some((row) => row.startsWith("Implement"))).toBe(false);
});

test("the focus goes to the line that holds the step, where another folds those before", async () => {
  await open("conflict");
  await press(step(/more stages? ahead/));
  await press(step(/^Deliver/));
  const ahead = step(/^Show fewer/);
  await press(ahead);
  const [own] = within(timeline()).getAllByRole("button", {
    name: /^Deliver/,
    expanded: true,
  });
  if (own === undefined) throw new Error("no row of the opened stage");
  await press(own);
  expect(card().querySelectorAll(".ofs-path-rest")).toHaveLength(2);
  expect(document.activeElement).toBe(ahead);
});

test("closing the row of a stage whose step is folded away puts the focus on the line that folds it", async () => {
  await open("window-rounds");
  const rest = step(/more stages/);
  await press(rest);
  await press(step(/^Review/));
  await press(rest);
  const [own] = within(timeline()).getAllByRole("button", {
    name: /^Review: completed/,
    expanded: true,
  });
  if (own === undefined) throw new Error("no row of the opened stage");
  await press(own);
  expect(document.activeElement).toBe(rest);
});

test("a step that ran before and is ahead again can be opened", async () => {
  await open("path-again");
  const review = step(/^Review/);
  expect(review.textContent).toBe("Review: ahead");
  await press(review);
  expect(rows()).toContain("Review open");
});

test("a press on a step goes back to the timeline from another tab", async () => {
  await open("path-sent-back");
  await press(screen.getByRole("tab", { name: /^Artifacts/ }));
  await press(step(/^Plan/));
  expect(rows()).toContain("Plan open");
});

test("a step without an agent that succeeded at once is no row, and the card of the row before it names it", async () => {
  await open("path-sent-back");
  openEarlier();
  expect(rows()).not.toContain("Note change");
  const cards = [
    ...timeline().querySelectorAll(".ofs-stage-said, .ofs-says-more"),
  ].map((line) => cardOf(line)["Followed by"]);
  expect(cards).toContain("Note change");
});

test("the card's title alone leads to the whole blueprint", async () => {
  await open("path-sent-back");
  const link = within(card()).getByRole("link", { name: "Stages" });
  expect(within(card()).getAllByRole("link")).toEqual([link]);
  expect(link.getAttribute("href")).toBe("/storefront-00000001/blueprint");
});
