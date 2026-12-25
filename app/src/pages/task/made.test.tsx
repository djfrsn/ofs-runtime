/**
 * What the runtime makes of a task, in the tab Artifacts beside it: the page of its reviews and
 * its evidence sheet among the documents, each where the task has it, and the pictures its proofs
 * kept under their own name. A page that is open stands in a frame, which the page of these tests
 * does not load: that is looked at in a real browser (`test/browser/next/task-made.test.ts`).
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

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await pass();
}

const panel = () => screen.getByRole("tabpanel", { name: "Artifacts" });
const heads = () =>
  within(panel())
    .queryAllByRole("heading")
    .map((one) => one.textContent);
/** Each link of the list that leads into the page, with its address after the task's. */
const entries = () =>
  within(panel())
    .getAllByRole("link")
    .map((one) => [
      one.textContent,
      (one.getAttribute("href") ?? "").replace(/^.*\/tasks\/t-\w+/, ""),
    ]);
const shots = () => screen.queryByRole("group", { name: "Screenshots" });

test("a task with a review, a sheet and pictures lists the two pages among its documents, and the pictures under their name", async () => {
  await open("made");
  expect(heads()).toEqual(["Pull request1", "Documents3", "Screenshots3"]);
  expect(entries().slice(1, 7)).toEqual([
    [
      "Design: the nightly indexHTML · from Plan · v2",
      "?view=documents&doc=design.html",
    ],
    ["ReviewHTML · from Review · approved, 2 notes", "?view=review"],
    ["Evidence sheetHTML · 4 proofs passed · 3 screenshots", "?view=sheet"],
    [
      "Phone: AC4/search-390x844.png, 390×844, in the evidence sheet",
      "?view=sheet",
    ],
    [
      "Tablet: AC4/search-820x1180.png, 820×1180, in the evidence sheet",
      "?view=sheet",
    ],
    [
      "Desktop: AC4/search-1440x900.png, 1440×900, in the evidence sheet",
      "?view=sheet",
    ],
  ]);
  // What of the pictures the page cannot do is said once, under them.
  expect(panel().textContent).toContain(
    "Not built yet: a picture by itself. The evidence sheet holds each one.",
  );
});

test("the review's line counts the rounds that were made, and says findings where one of them blocks", async () => {
  await open("made-rounds");
  expect(heads()).toEqual(["Pull request1", "Documents1"]);
  expect(entries().slice(1, 2)).toEqual([
    [
      "ReviewHTML · from Review · approved, 3 findings · 2 rounds",
      "?view=review",
    ],
  ]);
  // A task without a proof plan has no sheet and no picture, and nothing is drawn in their place.
  expect(within(panel()).queryByRole("link", { name: /^Evidence/ })).toBeNull();
  expect(shots()).toBeNull();
  expect(panel().textContent).not.toContain("Not built yet");
});

test("pictures of a task without a sheet are switched off, and the sheet that is asked for says why it is not there", async () => {
  await open("made-off");
  // The archive a proof kept is no picture.
  expect(heads()).toEqual(["Screenshots2"]);
  const group = shots();
  if (group === null) throw new Error("no pictures");
  expect(within(group).queryAllByRole("link")).toEqual([]);
  const off = within(group).getAllByRole("button");
  expect(off.map((one) => one.getAttribute("aria-disabled"))).toEqual([
    "true",
    "true",
  ]);
  expect(off[0]?.textContent).toBe(
    "Desktop: AC2/search-1440x900.png, 1440×900",
  );
  // A picture whose screen is not known is named by its file.
  expect(off[1]?.textContent).toMatch(
    /^(?:implementation-checkpoint-){8}\.png: AC2\//,
  );
  expect(within(panel()).queryByRole("link")).toBeNull();
  expect(panel().textContent).toContain(
    "Not built yet: opening a picture. This task has no evidence sheet that would hold them.",
  );
  const shown = screen.getByRole("region", { name: "Evidence sheet" });
  expect(shown.textContent).toContain(
    "This task has no evidence sheet: it has no proof plan that a person approved.",
  );
  expect(shown.querySelector("iframe")).toBeNull();
});

test("a review that was skipped is no page: the list has none, and its address says so", async () => {
  await open("made-none");
  expect(panel().textContent).toBe(
    "Nothing yet. The pull request and any documents a stage saves show up here.",
  );
  expect(screen.queryByRole("tab", { name: "Timeline" })).toBeNull();
  const shown = screen.getByRole("region", { name: "Review" });
  expect(shown.textContent).toContain("This task has no review.");
  expect(shown.querySelector("iframe")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Back to task" }));
  await pass();
  expect(screen.getByRole("tab", { name: "Timeline" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Review" })).toBeNull();
});
