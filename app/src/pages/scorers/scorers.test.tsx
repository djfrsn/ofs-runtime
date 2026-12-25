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
import { BENCH } from "./scorers.bench.ts";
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
  for (const id of BENCH.keys())
    expect(seededServer(`scorers/${id}`), id).toBeDefined();
});

test("the list counts over the scorers of this factory only, in the weeks the server gives", async () => {
  await open("three");
  // The rate is of the validated scorers only; the tasks are of every one.
  expect(stat("Overall pass rate")).toContain("78%");
  expect(stat("Overall pass rate")).toContain("Over 1 validated of 3 scorers");
  expect(stat("Tasks evaluated")).toContain("372");
  expect(stat("Lowest pass rate")).toContain("78%");
  expect(stat("Lowest pass rate")).toContain("pr-quality · validated");
  expect(stat("Validated")).toContain("1of 3");
  expect(stat("Validated")).toContain("2 still being labelled");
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
  expect(first.textContent).toContain("Validated · 8 of 10 on failed tasks");
  expect(first.textContent).toContain("≥ $13.86");
  expect(first.textContent).toContain("Samples 100%");
  expect(within(first).queryByRole("button")).toBeNull();
  expect(card("triage-clarity").textContent).toContain(
    "Unvalidated · 14 of 20 labelled",
  );
});

test("the card of a scorer that is not validated has its tasks, cost and labels, and no rate", async () => {
  await open("three");
  const text = card("tests-run").textContent;
  expect(text).toContain("pass rate –");
  expect(text).toContain("Its grades are hidden until it is validated");
  expect(text).toContain("269 tasks scored in 12 weeks · ≥ $12.01");
  expect(text).toContain("Unvalidated · 20 labelled");
  expect(text).toContain("you agree on 5 of 10 tasks the judge failed");
  expect(text).not.toMatch(/9\d%/);
});

/** Every button of the board that the control room cannot work yet, by its words. */
const OFF = [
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
  fireEvent.focus(screen.getByRole("button", { name: /Last 12 weeks/ }));
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
});

test("no scorer: the page says how to add the built-in one, and how to score with it", async () => {
  await open("none");
  expect(words()).toContain("This factory has no scorer yet.");
  expect(words()).toContain(
    "To add the built-in one, quality, run ofs doctor: it prints the command that copies it to scorers/quality/scorer.md",
  );
  expect(words()).toContain("ofs score <task> --scorer quality");
  expect(screen.getByRole("button", { name: /^Copy/ })).toBeDefined();
});

test("a scorer that never scored has dashes, not zeros of a rate", async () => {
  await open("never-scored");
  expect(stat("Overall pass rate")).not.toContain("0%");
  expect(stat("Lowest pass rate")).toContain(
    "No validated scorer has a verdict",
  );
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
  expect(card("pr-quality").textContent).toContain(
    "313 tasks scored, all time",
  );
  expect(words()).toContain("The server does not give the weeks");
  expect(words()).not.toContain("in the last 12 weeks");
});

test("one scorer: its numbers, its validation and the tasks it scored", async () => {
  await open("one");
  expect(stat("Pass rate")).toContain("78%");
  expect(stat("Pass rate")).toContain("313 tasks scored in 12 weeks");
  expect(stat("Agreement")).toContain("80%");
  expect(stat("Agreement")).toContain(
    "On tasks it failed · 8 of 10 · validated",
  );
  expect(stat("All-time scorer cost")).toContain("≥ $13.86");
  expect(stat("All-time scorer cost")).toContain(
    "about $0.04 a call, 338 judge calls",
  );
  const record = region("Validation");
  expect(record.textContent).toContain("Kappa 0.71");
  expect(record.textContent).toContain(
    "Bound to rubric 9f2c41 and the judge's model judge-large (24); changing either ends its validation",
  );
  expect(stat("On tasks it failed")).toContain("80%");
  expect(stat("On tasks it failed")).toContain("8 of 10 agree with you");
  expect(stat("On tasks it passed")).toContain("93%");
  expect(stat("On tasks it passed")).toContain("13 of 14 agree with you");
  expect(stat("Same label twice")).toContain("9 of 10");
  const table = within(main()).getByRole("table", { name: "Scored tasks" });
  expect(within(table).getAllByRole("row")).toHaveLength(11);
  const task = within(table).getAllByRole("link", {
    name: /^Keep the cart when the session ends/,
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

test("a scorer that is not validated: its counts, its cost and both sides of the record, and no grade", async () => {
  await open("one-not-validated");
  expect(stat("Tasks graded")).toContain("269");
  expect(stat("All-time scorer cost")).toContain("≥ $12.01");
  expect(stat("Labels done")).toContain("20of 20");
  expect(stat("On tasks it failed")).toContain("5 of 10 agree with you");
  expect(stat("On tasks it passed")).toContain("10 of 10 agree with you");
  expect(stat("Same label twice")).toContain("6 of 10");
  expect(stat("Same label twice")).toContain("Its rubric is unclear");
  expect(region("Validation").textContent).toContain(
    "Not validated: you agree on 5 of 10 tasks the judge failed, and 80% is needed",
  );
  expect(region("Trend").textContent).toContain(
    "Hidden until the scorer is validated",
  );
  expect(region("Scored tasks").textContent).toContain(
    "269 tasks graded. What it said of them is hidden until it is validated",
  );
  expect(within(main()).queryByRole("group", { name: "Pass rate" })).toBeNull();
  expect(
    within(main()).queryByRole("table", { name: "Scored tasks" }),
  ).toBeNull();
});

test("a scorer without a record says so, and how to ask its judge twice", async () => {
  await open("one-no-record");
  expect(stat("Labels done")).toContain("14of 20");
  expect(stat("On tasks it failed")).toContain("No labels compared yet");
  expect(stat("Same label twice")).toContain("ofs score repeat triage-clarity");
  expect(region("Validation").textContent).toContain(
    "Not validated: no agreement record yet",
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
