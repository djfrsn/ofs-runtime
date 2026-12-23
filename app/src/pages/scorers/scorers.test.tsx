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
const card = (name: string) => within(main()).getByRole("region", { name });

test("every state of the bench opens the page", () => {
  for (const id of SCORERS_BENCH.keys())
    expect(seededServer(`scorers/${id}`), id).toBeDefined();
});

test("the list counts over the scorers of this factory only", async () => {
  await open("three");
  expect(stat("Overall pass rate")).toContain("84 %");
  expect(stat("Overall pass rate")).toContain("1 of 3 validated");
  expect(stat("Verdicts")).toContain("724");
  expect(stat("Lowest scorer")).toContain("pr-quality");
  expect(stat("Lowest scorer")).toContain("78% pass rate");
  expect(stat("Improving scorers")).toContain("2 of 3");
  expect(words()).not.toContain("docs-quality");
});

test("each scorer has a card that says whether it is validated and leads to it", async () => {
  await open("three");
  const first = card("PR quality");
  expect(first.textContent).toContain("Validated");
  expect(first.textContent).toContain("338 verdicts");
  expect(first.textContent).toContain("up 7.3 points in 4 weeks");
  expect(
    within(first).getByRole("link", { name: "Open" }).getAttribute("href"),
  ).toBe(`/${SHOP.id}/scorers?scorer=pr-quality`);
  expect(card("Tests run").textContent).toContain("Not validated");
});

test("what the control room cannot do yet is drawn off, and says so", async () => {
  await open("three");
  const off = screen.getByRole("button", { name: /New scorer/ });
  expect(off.getAttribute("aria-disabled")).toBe("true");
  fireEvent.focus(off);
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
});

test("scoring a task is a command to copy", async () => {
  await open("three");
  fireEvent.click(screen.getByRole("button", { name: "Score a task" }));
  await pass();
  expect(document.body.textContent).toContain("ofs score <task>");
});

test("no scorer: the page says how one is made", async () => {
  await open("none");
  expect(words()).toContain("This factory has no scorer yet.");
  expect(words()).toContain("ofs score <task>");
});

test("a scorer that never scored has dashes, not zeros of a rate", async () => {
  await open("never-scored");
  expect(stat("Overall pass rate")).not.toContain("0%");
  expect(stat("Lowest scorer")).toContain("No scorer has a verdict yet");
  expect(card("PR quality").textContent).toContain(
    "No verdict in the last 12 weeks",
  );
});

test("a server that does not give the weeks: the cards say so and nothing is made up", async () => {
  await open("fields-absent");
  expect(stat("Improving scorers")).toContain("Not recorded");
  expect(card("PR quality").textContent).not.toContain("in 4 weeks");
  expect(words()).toContain("No scorer gave a verdict in the last 12 weeks");
});

test("one scorer: its numbers, its record and its latest verdicts", async () => {
  await open("one");
  expect(stat("Pass rate")).toContain("78 %");
  expect(stat("Verdicts")).toContain("338");
  expect(stat("Agreement with a person")).toContain("88 %");
  expect(stat("Agreement with a person")).toContain("Over 24 labelled pairs");
  const cost = within(main()).getByRole("group", { name: "Scorer cost" });
  expect(cost.getAttribute("aria-disabled")).toBe("true");
  expect(cost.getAttribute("title")).toBe("Not built yet");
  const record = card("Agreement with a person's labels");
  expect(record.textContent).toContain("Cohen's kappa0.71");
  const table = within(main()).getByRole("table", { name: "Latest verdicts" });
  expect(within(table).getAllByRole("row")).toHaveLength(11);
  expect(
    within(table).getByRole("link", { name: "t-scored0" }).getAttribute("href"),
  ).toBe(`/${SHOP.id}/tasks/t-scored0`);
  expect(
    screen.getByRole("link", { name: "All scorers" }).getAttribute("href"),
  ).toBe(`/${SHOP.id}/scorers`);
});

test("the cost by day is a tab that is off", async () => {
  await open("one");
  const tab = screen.getByRole("tab", { name: /Daily cost/ });
  expect(tab.getAttribute("aria-disabled")).toBe("true");
});

test("validating a scorer is a command with its name", async () => {
  await open("one-no-record");
  expect(words()).toContain("No agreement record yet");
  fireEvent.click(screen.getByRole("button", { name: "How to validate" }));
  await pass();
  expect(document.body.textContent).toContain(
    "ofs score agreement triage-clarity --labels <file>",
  );
});

test("the Config tab says what the scorer's file says", async () => {
  await open("one-not-validated");
  fireEvent.click(screen.getByRole("tab", { name: "Config" }));
  await pass();
  expect(words()).toContain("stages implement, review");
  expect(words()).toContain("50% of the tasks that end");
  expect(words()).toContain("20 labelled pairs, 80% agreement");
  const labels = within(main()).getByRole("table", { name: "Labels" });
  expect(within(labels).getAllByRole("row")).toHaveLength(4);
});

test("a server that does not give the file: the Config tab says so", async () => {
  await open("one-fields-absent");
  expect(stat("Pass rate")).toContain("78 %");
  fireEvent.click(screen.getByRole("tab", { name: "Config" }));
  await pass();
  expect(words()).toContain("The factory's files could not be read");
});

test("a scorer the factory does not have: the page says so and leads back", async () => {
  await open("one-unknown");
  expect(words()).toContain("This factory has no scorer no-such-scorer.");
  expect(screen.getByRole("link", { name: "All scorers" })).toBeDefined();
});

test("an answer that cannot be read, and a server that does not answer", async () => {
  await open("cannot-be-read");
  await pass(60_000);
  expect(words()).toContain(
    "The server's answer about the scorers cannot be read.",
  );
});
