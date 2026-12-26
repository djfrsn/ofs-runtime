/** The question whether a task that failed is finished after all: asked, answered, and gone by. */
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
import { firstLines, type MatchFile } from "../../kit/match-lines.tsx";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { shareSaid } from "./match-words.ts";
import { FIRST_YES } from "./seed-match.ts";

const WIDE = window.innerWidth;
beforeEach(() => {
  vi.useFakeTimers();
  window.innerWidth = 1440;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.innerWidth = WIDE;
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const said = () => screen.getByRole("main").textContent;
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const YES = "Yes, it's finished";
const NO = "No, it isn't";
const { commit, task } = FIRST_YES;

async function press(name: string | RegExp) {
  fireEvent.click(button(name));
  await pass();
}

test.each([
  ["looks-finished", "This failed task looks finishedInbox"],
  ["looks-finished", "Nearly all of this task's work is on main"],
  ["looks-finished", "41 of 42 changed lines · 98%"],
  ["looks-finished", "In this task, not on main1 line"],
  ["looks-finished", "On main, not in this task8 lines"],
  ["looks-finished", "Looks finished7c03e9a on main · 98%"],
  ["looks-finished-partly", "About two thirds of this task's work is on main"],
  ["looks-finished-partly", "The whole file; it has no lines to show."],
  ["looks-finished-several", "1 of 6"],
  ["looks-finished-cancelled", "This cancelled task looks finished"],
  ["looks-finished-cancelled", "It stays Cancelled."],
  ["looks-finished-cancelled", "not on the target branch"],
  ["looks-finished-long", "3+ lines"],
  ["looks-finished-long", "29 more files differ, not kept with the match."],
  ["confirmed", "Looked finished"],
  ["confirmed", "41 of the task's 42 changed lines are on main"],
  ["not-finished", "Not finished"],
])("%s says: %s", async (state, words) => {
  await open(state);
  expect(said()).toContain(words);
});

test("nothing is said to be written by a model: nobody wrote an explanation", async () => {
  await open("looks-finished");
  expect(said()).not.toMatch(/model wrote|Written by|Explanation/i);
});

test("until it is answered, the failure and its commands are not there twice", async () => {
  await open("looks-finished");
  expect(screen.queryByRole("button", { name: /^Retry/ })).toBeNull();
});

test("yes sends the commit on the page, and the page says who confirmed it, still failed", async () => {
  const server = await open("looks-finished");
  await press(YES);
  expect(server.sent).toEqual([["/api/act/task/confirm", { task, commit }]]);
  expect(commit).toHaveLength(40);
  expect(said()).toContain("Resolved by sam");
  expect(said()).toContain("Failed");
  expect(screen.queryByRole("button", { name: YES })).toBeNull();
});

test("no sends the same commit, and the failed task has its commands again", async () => {
  const server = await open("looks-finished-refusing");
  await press(NO);
  expect(server.sent).toEqual([["/api/act/task/refuse", { task, commit }]]);
  const line = screen.getByText("Not finished").closest(".ofs-says-more");
  if (line === null) throw new Error("no line");
  expect(cardOf(line)).toMatchObject({
    Commit: "7c03e9a",
    Branch: "main",
    By: "sam",
  });
  button(/^Retry/);
});

test("while an answer is on its way neither is given again", async () => {
  const server = await open("looks-finished-sending");
  await press(YES);
  expect(button(NO).getAttribute("aria-disabled")).toBe("true");
  await press(NO);
  expect(server.sent).toHaveLength(1);
});

test("an answer the server does not take leaves the question, says why and gives the command", async () => {
  await open("looks-finished-refused");
  await press(YES);
  expect(screen.getByRole("alert").textContent).toContain("could not be given");
  expect(said()).toContain(`ofs resolve ${task} --confirm ${commit}`);
  button(YES);
});

test("when somebody answered first, it says so beside what the task is now, and gives no command", async () => {
  await open("looks-finished-elsewhere");
  await press(YES);
  expect(screen.getByRole("alert").textContent).toBe(
    "Your answer was not recordedTask t-look1 is resolved already. This is how the task is now.",
  );
  expect(said()).toContain("Resolved by release-desk");
  expect(said()).not.toContain("--confirm");
});

test("a delegate no rule gives resolve is shown the question, and has the command where a person has the answer", async () => {
  const server = await open("looks-finished-delegate");
  await press(NO);
  expect(document.body.textContent).toContain(
    `ofs resolve ${task} --refuse ${commit}`,
  );
  expect(document.body.textContent).toContain("gives it resolve in factory");
  expect(server.sent).toEqual([]);
});

test("one of six: the arrows go around, and after an answer the next one is offered", async () => {
  const server = await open("looks-finished-several");
  const at = () => server.services.addresses.current();
  const first = at();
  await press("The one before");
  expect(at()).toMatch(/\/tasks\/t-look6$/);
  act(() => server.services.addresses.go(first));
  await pass();
  await press("The next one");
  expect(at()).toMatch(/\/tasks\/t-look2$/);
  act(() => server.services.addresses.go(first));
  await pass();
  await press(YES);
  expect(said()).toContain("5 more tasks look finished");
  expect(
    screen
      .getByRole("link", { name: "Check the next one" })
      .getAttribute("href"),
  ).toMatch(/\/tasks\/t-look2$/);
});

test("narrow: the question stands alone, the task is behind it and leads back to it", async () => {
  window.innerWidth = 390;
  await open("looks-finished-several");
  expect(screen.queryByRole("tab", { name: "Timeline" })).toBeNull();
  await press("Open the task");
  screen.getByRole("tab", { name: "Timeline" });
  expect(screen.queryByRole("button", { name: YES })).toBeNull();
  await press("Check it");
  await press(YES);
  expect(said()).toContain("Resolved");
  expect(said()).toContain("It stays Failed in the counts.");
  expect(said()).toContain("5 more in your Inbox");
  expect(
    screen.getByRole("link", { name: "Next" }).getAttribute("href"),
  ).toMatch(/\/tasks\/t-look2$/);
  await press("Open the task");
  screen.getByRole("tab", { name: "Timeline" });
});

test("the first five lines are shown, the rest behind a button", async () => {
  await open("looks-finished-partly");
  const side = within(
    screen
      .getByRole("heading", { name: "In this task, not on main" })
      .closest("section") ?? document.body,
  );
  const lines = () => side.queryAllByText(/^(put in|taken away):/).length;
  expect(lines()).toBe(5);
  fireEvent.click(side.getByRole("button", { name: /^11 more lines/ }));
  expect(lines()).toBe(16);
  fireEvent.click(side.getByRole("button", { name: /^Show fewer/ }));
  expect(lines()).toBe(5);
});

const file = (name: string, count: number): MatchFile => ({
  name,
  path: name,
  lines: Array.from({ length: count }, (_, at) => ({
    at,
    kind: "added",
    text: name,
  })),
});

test("a file with no lines takes a place, and those after the last place are counted", () => {
  const found = firstLines([file("a", 0), file("b", 3), file("c", 4)], 3);
  expect(found.files.map(({ lines }) => lines.length)).toEqual([0, 2]);
  expect(found.hidden).toBe(1 + 4);
});

test.each([
  [100, "All"],
  [90, "Nearly all"],
  [89, "Most"],
  [79, "About three quarters"],
  [62, "About two thirds"],
  [61, "More than half"],
])("%d percent is said as %s", (matching, much) => {
  const match = { repo: "r", branch: "main", commit, at: "", total: 100 };
  expect(shareSaid({ ...match, matching })).toBe(
    `${much} of this task's work is on main`,
  );
});
