/**
 * The lists of a task's page as one line each, the stages before the one it is in, and the risk on
 * the row of a review, over its made-up server. How the part itself opens and closes: `kit/line-fold.test.tsx`.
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
import { openEarlier } from "./earlier.testing.ts";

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

/** The line a button opens, with all it says. */
const lineOf = (button: HTMLElement | undefined) =>
  button?.closest(".ofs-line-fold-line")?.textContent;

const buttons = (name: string) => screen.getAllByRole("button", { name });

test("the stages before are closed rows, and what each shows is there once it is opened", async () => {
  await open("review-loop");
  openEarlier();
  const before = document.querySelector<HTMLElement>(".ofs-stages-before");
  if (before === null) throw new Error("no stages before");
  expect(before.querySelectorAll(".ofs-stage-row").length).toBeGreaterThan(3);
  expect(before.querySelectorAll(".ofs-block")).toHaveLength(0);
  const [review] = within(before).getAllByRole("button", {
    name: "Review: completed",
  });
  if (review === undefined) throw new Error("no review");
  fireEvent.click(review);
  await pass();
  expect(document.querySelector(".ofs-block-lead")?.textContent).toBe(
    "Changes requested",
  );
});

test.each([
  [
    "changes-files",
    "Files changed",
    "Files changed5 files · +142 lines put in −18 lines taken away",
  ],
  ["changes-files-log", "Files changed", "Files changed53+ files"],
])(
  "the view of %s opens on one closed line with its count, and a press opens it",
  async (state, name, line) => {
    await open(state);
    const [list] = buttons(name);
    expect(list?.getAttribute("aria-expanded")).toBe("false");
    expect(lineOf(list)).toBe(line);
    const shown = within(screen.getByRole("region", { name }));
    expect(shown.queryAllByRole("listitem")).toEqual([]);
    if (list !== undefined) fireEvent.click(list);
    expect(shown.getAllByRole("listitem").length).toBeGreaterThan(1);
  },
);

test("the commits and the files a task changed are a line each, with how many there are", async () => {
  await open("changes-files");
  const ways = screen.getByRole("group", { name: "What the task changed" });
  expect(ways.textContent).toMatch(/Commits\d.*Files changed5\+142/);
});

test("the bars on a review's row say the level to a screen reader, and on focus what it means and why", async () => {
  await open("review-loop");
  openEarlier();
  const bars = screen.getByRole("img", { name: /^High risk\. / });
  expect(bars.textContent).toBe("");
  expect(bars.querySelectorAll("[data-on=true]")).toHaveLength(3);
  fireEvent.focus(bars);
  await pass();
  const words = screen.getByRole("tooltip").textContent;
  expect(words).toContain("One reviewer, on a stronger model.");
  expect(words).toContain(
    "It changes package.json, which this factory lists as high risk.",
  );
  // On the row of the review, and on its row in the question.
  for (const medium of screen.getAllByRole("img", { name: /^Medium risk\. / }))
    expect(medium.querySelectorAll("[data-on=true]")).toHaveLength(2);
  const low = screen.getByRole("img", { name: /^Low risk\. / });
  expect(low.querySelectorAll("[data-on=true]")).toHaveLength(1);
  expect(low.closest("li")?.textContent).toContain("Review skipped");
});
