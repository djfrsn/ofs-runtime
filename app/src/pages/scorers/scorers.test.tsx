/** What the Scorers page says, in the frame over its made-up server; its look: `test/browser/next/`. */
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
import { SCORERS_BENCH } from "./scorers.bench.ts";
import { SHOP } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`scorers/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./scorers.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const words = () => main().textContent;
const stat = (name: string) =>
  within(main()).getByRole("group", { name }).textContent;
const region = (name: string) => within(main()).getByRole("region", { name });
/** The card of a scorer: one link, named by all it says. */
const card = (slug: string) =>
  within(main()).getByRole("link", { name: new RegExp(`^${slug}\\b`) });

test("every state of the bench opens the page", () => {
  for (const id of SCORERS_BENCH.keys())
    expect(seededServer(`scorers/${id}`), id).toBeDefined();
});

test("the list counts over the scorers of this factory only, in the weeks the server gives", async () => {
  await open("three");
  expect(stat("Overall pass rate")).toContain("84%");
  expect(stat("Overall pass rate")).toContain(
    "Across 372 scored tasks; 3 scorers",
  );
  expect(stat("Tasks evaluated")).toContain("372");
  expect(stat("Lowest pass rate")).toContain("78%");
  expect(stat("Lowest pass rate")).toContain("pr-quality · validated");
  expect(stat("Validated")).toContain("1of 3");
  expect(stat("Validated")).toContain("1 still being labelled");
  expect(words()).not.toContain("docs-quality");
});

test("the board's groups are there in its order: built-in, custom, judges", async () => {
  await open("three");
  const groups = within(main())
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
  expect(groups).toEqual([
    "Pass rate by scorer",
    "Built-in",
    "Custom",
    "Judges",
  ]);
  expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
    "Scorers",
  );
});

test("each scorer has a card with its rate, what it sampled, its validation, and the way to it", async () => {
  await open("three");
  // The whole card is the link: there is no button in it to open the scorer.
  const first = card("pr-quality");
  expect(first.getAttribute("href")).toBe(`/${SHOP.id}/scorers/pr-quality`);
  expect(first.textContent).toContain("pass rate 78%");
  expect(first.textContent).toContain("313 tasks scored in 12 weeks");
  expect(first.textContent).toContain("Validated");
  expect(first.textContent).toContain("Samples 100%");
  expect(within(first).queryByRole("button")).toBeNull();
  expect(card("tests-run").textContent).toContain(
    "Unvalidated · 12 of 20 labelled",
  );
  expect(card("triage-clarity").textContent).toContain("Unvalidated");
});

/** Every button of the board that the control room cannot work yet, by its words. */
const OFF = [
  /New scorer/,
  /^Repo/,
  /^Automation/,
  /^Worker/,
  /Last 12 weeks/,
  /Open scorers\/ in editor/,
];

test("what the control room cannot do yet is drawn off, and says so", async () => {
  await open("three");
  for (const name of OFF) {
    const off = screen.getByRole("button", { name });
    expect(off.getAttribute("aria-disabled"), String(name)).toBe("true");
  }
  fireEvent.focus(screen.getByRole("button", { name: /New scorer/ }));
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
});

test("no scorer: the page says how one is made", async () => {
  await open("none");
  expect(words()).toContain("This factory has no scorer yet.");
  expect(words()).toContain("ofs score <task>");
});

test("a scorer that never scored has dashes, not zeros of a rate", async () => {
  await open("never-scored");
  expect(stat("Overall pass rate")).not.toContain("0%");
  expect(stat("Lowest pass rate")).toContain("No scorer has a verdict yet");
  const one = card("pr-quality");
  expect(one.textContent).toContain("No verdict in the last 12 weeks");
  expect(one.textContent).toContain("0 tasks scored in 12 weeks");
});

test("a server that gives no weeks: the numbers are of all time and say so, and none is made up", async () => {
  await open("fields-absent");
  expect(stat("Tasks evaluated")).toContain("not recorded");
  expect(stat("Tasks evaluated")).toContain(
    "The server does not count the tasks",
  );
  expect(card("pr-quality").textContent).toContain("338 verdicts, all time");
  expect(words()).toContain("The server does not give the weeks");
  expect(words()).not.toContain("in the last 12 weeks");
});

test("one scorer: its numbers, its validation and the tasks it scored", async () => {
  await open("one");
  expect(stat("Pass rate")).toContain("78%");
  expect(stat("Pass rate")).toContain("313 tasks scored in 12 weeks");
  expect(stat("Agreement")).toContain("88%");
  expect(stat("Agreement")).toContain("With you on 24 labelled · validated");
  const cost = within(main()).getByRole("group", {
    name: "All-time scorer cost",
  });
  expect(cost.getAttribute("aria-disabled")).toBe("true");
  expect(cost.textContent).toContain("not built yet");
  const record = region("Validation");
  expect(record.textContent).toContain("Kappa 0.71");
  expect(record.textContent).toContain("Bound to rubric 9f2c41");
  for (const name of [
    "On tasks it failed",
    "On tasks it passed",
    "Same label twice",
  ])
    expect(
      within(record).getByRole("group", { name }).getAttribute("aria-disabled"),
    ).toBe("true");
  const table = within(main()).getByRole("table", { name: "Scored tasks" });
  expect(within(table).getAllByRole("row")).toHaveLength(11);
  const task = within(table).getAllByRole("link", {
    name: "Keep the cart when the session ends",
  })[0];
  expect(task?.getAttribute("href")).toBe(`/${SHOP.id}/tasks/t-scored0`);
  expect(
    within(main()).getByRole("link", { name: "Scorers" }).getAttribute("href"),
  ).toBe(`/${SHOP.id}/scorers`);
  expect(region("Proposals from its failed tasks").textContent).toContain(
    "Not built yet",
  );
});

test("the board's cards of one scorer are there in its order", async () => {
  await open("one");
  const cards = within(main())
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
  expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
    "pr-quality",
  );
  expect(cards).toEqual([
    "Trend",
    "Validation",
    "Scored tasks",
    "Proposals from its failed tasks",
  ]);
});

test("the scored tasks are filtered by their result; a filter nothing feeds is off", async () => {
  await open("one");
  fireEvent.click(screen.getByRole("button", { name: /^Fail/ }));
  await pass();
  const table = within(main()).getByRole("table", { name: "Scored tasks" });
  expect(within(table).getAllByRole("row")).toHaveLength(4);
  expect(table.textContent).not.toContain("Pass");
  expect(
    screen
      .getByRole("button", { name: "Flagged" })
      .getAttribute("aria-disabled"),
  ).toBe("true");
  expect(
    screen
      .getByRole("button", { name: /Daily cost/ })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});

test("a task whose title the server does not give is named by its id", async () => {
  await open("one-fields-absent");
  const table = within(main()).getByRole("table", { name: "Scored tasks" });
  expect(within(table).getByRole("link", { name: "t-scored0" })).toBeDefined();
});

test("a scorer without a record says how it is validated", async () => {
  await open("one-no-record");
  expect(stat("Agreement")).toContain("No labels yet");
  expect(region("Validation").textContent).toContain(
    "ofs score agreement <scorer> --labels <file>",
  );
});

test("the Config tab says what the scorer's file says", async () => {
  await open("one-not-validated");
  fireEvent.click(screen.getByRole("tab", { name: "Config" }));
  await pass();
  const file = region("scorers/pr-quality/scorer.md");
  expect(file.textContent).toContain("Read-only");
  // The text of the file as it is: its marks are not drawn as a heading or a list.
  expect(file.querySelector("pre")?.textContent).toContain("# Rubric");
  expect(file.querySelector("pre")?.textContent).toContain(
    "- **solid**: the change does what the request asks",
  );
  expect(
    within(file)
      .getByRole("button", { name: /Open in editor/ })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});

test("a server that does not give the file: the Config tab says so", async () => {
  await open("one-fields-absent");
  fireEvent.click(screen.getByRole("tab", { name: "Config" }));
  await pass();
  expect(words()).toMatch(
    /The factory's files could not be read|does not send the text of this scorer's file/,
  );
});

test("a scorer the factory does not have: the page says so and leads back", async () => {
  await open("one-unknown");
  expect(words()).toContain("This factory has no scorer no-such-scorer.");
  expect(within(main()).getByRole("link", { name: "Scorers" })).toBeDefined();
});

test("an answer that cannot be read", async () => {
  await open("cannot-be-read");
  await pass(60_000);
  expect(words()).toContain(
    "The server's answer about the scorers cannot be read.",
  );
});
