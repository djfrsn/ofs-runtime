/**
 * The lists of a task's page as one line each, and what a review says at a glance, over its made-up
 * server. How the part itself opens and closes: `kit/line-fold.test.tsx`.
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

/** The first review of the state with three of them: one blocker and two smaller findings. */
async function openReview() {
  await open("review-loop");
  openEarlier();
  const [review] = buttons("Review");
  const card = review?.closest("li");
  if (review === undefined || !card) throw new Error("no review");
  return { review, card };
}

test("in the stages before every list is one closed line that says what is in it", async () => {
  await open("delivered");
  openEarlier();
  const folds = [
    ...document.querySelectorAll(
      ".ofs-stages-before .ofs-stages .ofs-line-fold",
    ),
  ];
  expect(folds.length).toBeGreaterThan(2);
  expect(folds.map((fold) => fold.getAttribute("data-open"))).toEqual(
    folds.map(() => "false"),
  );
  expect(lineOf(buttons("CI checks")[0])).toContain("2/3 checks passed");
  expect(lineOf(buttons("Review")[0])).toContain("Approvedgpt-terra0 findings");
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

test("a review's closed line has its verdict, its blockers and all of its findings", async () => {
  const { review } = await openReview();
  expect(review.getAttribute("aria-expanded")).toBe("false");
  expect(lineOf(review)).toBe(
    "ReviewChanges requestedGPT-5.6 Luna1 blocker3 findings",
  );
});

test("an opened review has only its blocker open", async () => {
  const { review, card } = await openReview();
  fireEvent.click(review);
  await pass();
  const findings = [...card.querySelectorAll(".ofs-round-finding button")];
  expect(
    findings.map((one) => [one.textContent, one.getAttribute("aria-expanded")]),
  ).toEqual([
    ["BlocksThe old index is deleted before the new one is whole.", "true"],
    ["MediumThe swap is not covered by a test.", "false"],
    ["LowThe page still names the old job.", "false"],
  ]);
  expect(card.textContent).toContain("index.ts:42");
  expect(card.textContent).toContain("A search between the two finds nothing.");
});

test("the bars say the level to a screen reader, and on focus what it means and why", async () => {
  const { card } = await openReview();
  const bars = within(card).getByRole("img", { name: /^High risk\. / });
  expect(bars.textContent).toBe("");
  expect(bars.querySelectorAll("[data-on=true]")).toHaveLength(3);
  fireEvent.focus(bars);
  await pass();
  const words = screen.getByRole("tooltip").textContent;
  expect(words).toContain("One reviewer, on a stronger model.");
  expect(words).toContain(
    "It changes package.json, which this factory lists as high risk.",
  );
  // On the card of the review, and on its row in the question.
  for (const medium of screen.getAllByRole("img", { name: /^Medium risk\. / }))
    expect(medium.querySelectorAll("[data-on=true]")).toHaveLength(2);
});

test("a change of low risk has no card: its mark stands on the row of the review", async () => {
  await open("review-loop");
  openEarlier();
  expect(buttons("Review")).toHaveLength(2);
  const low = screen.getByRole("img", { name: /^Low risk\. / });
  expect(low.querySelectorAll("[data-on=true]")).toHaveLength(1);
  expect(low.closest("li")?.textContent).toContain("Review skipped");
  expect(low.closest(".ofs-round-card")).toBeNull();
});

test("who reviewed is on the review's line once, by its everyday name, and on no finding", async () => {
  const { review, card } = await openReview();
  fireEvent.click(review);
  await pass();
  expect(within(card).getAllByRole("img", { name: "Codex" })).toHaveLength(1);
  expect(within(card).getAllByText("GPT-5.6 Luna")).toHaveLength(1);
  // A model without an everyday name is its id.
  const [, second] = buttons("Review");
  expect(second?.closest("li")?.querySelector(".kit-ran-on")?.textContent).toBe(
    "gpt-terra",
  );
});
