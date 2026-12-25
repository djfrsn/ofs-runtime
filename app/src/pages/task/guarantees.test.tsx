/** What the page of a task says of its application's guarantees, and where it says it. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { openEarlier } from "./earlier.testing.ts";
import { readTaskAnswer } from "./reads.ts";
import { entriesOf, visitRows } from "./rows.ts";
import { taskPath } from "./seed.ts";
import { GUARANTEE_STATES } from "./seed-guarantees.ts";
import { guaranteeRows } from "./guarantees.tsx";

const WIDE = window.innerWidth;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.innerWidth = WIDE;
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

/** Opens a state; `then` is what the server answers from now on, told by its stream. */
async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  let since: ReadonlyMap<string, object> = new Map();
  const { ask } = server.services;
  const services = {
    ...server.services,
    ask: async (path: string) => {
      const answer = since.get(path);
      return answer === undefined ? ask(path) : Response.json(answer);
    },
  };
  render(<Shell services={services} />);
  await act(() => import("./task.tsx"));
  await pass();
  return async (answers: ReadonlyMap<string, object>) => {
    since = answers;
    server.breakStream();
    server.returnStream();
    await pass();
  };
}

const said = (element: HTMLElement) =>
  (element.textContent ?? "").replaceAll("\u00A0", " ");
const main = () => said(screen.getByRole("main"));
const opener = () => screen.getByRole("button", { name: "Each guarantee" });

test.each([
  ["guarantees-kept", "6 guarantees keptChecked after Implement · 31m ago"],
  ["guarantees-kept", "Guarantees6 kept"],
  ["guarantees-broken", "Guarantees1 broke5 kept · 1 broke · checked after"],
  ["guarantees-broken", "From check guarantees"],
  ["guarantees-broken", "53 ms is 10 ms over the limit"],
  [
    "guarantees-broken",
    "What happens nextSent back to Implement with these numbers. Attempt 2 of 3.",
  ],
  ["guarantees-broken", "Before is commit 1a2b3c4, which"],
  ["guarantees-broken", "Guarantees1 broke · 5 kept"],
  ["guarantees-sent-back", "checked at Unit tests"],
  ["guarantees-sent-back", "From stage Unit tests"],
  ["guarantees-sent-back", "Sent back to Implement. Visit 2 of 3."],
  [
    "guarantees-limit",
    "The task waits on a person at the gate visit-limit, below.",
  ],
  ["guarantees-limit", "This is the last of 3 checks."],
  ["guarantees-unmeasured", "Guarantees1 not measured5 kept · 1 not measured"],
  ["guarantees-unmeasured", "The task went on to Review."],
  ["guarantees-nothing", "must have the key 'says'"],
  ["guarantees-nothing", "What happens nextThe task failed."],
  ["guarantees-unreadable", "The answer of the check cannot be read"],
  ["guarantees-long", "<b>"],
])("%s says: %s", async (state, words) => {
  await open(state);
  openEarlier();
  const closed = main();
  for (const line of screen.queryAllByRole("button", {
    name: "Each guarantee",
    expanded: false,
  }))
    fireEvent.click(line);
  expect(`${closed} ${main()}`).toContain(words);
});

test("what broke comes first, and the others stay in their order", async () => {
  await open("guarantees-broken");
  expect(
    screen.getAllByRole("rowheader").map((one) => one.firstChild?.textContent),
  ).toEqual([
    "search-p95",
    "index-size",
    "found-share",
    "open-todos",
    "old-links",
    "busy-night",
  ]);
});

test("kept ones are one line, which opens to each of them", async () => {
  await open("guarantees-kept");
  openEarlier();
  expect(screen.queryByRole("table")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Each guarantee" }));
  expect(within(screen.getByRole("table")).getAllByText("Kept")).toHaveLength(
    6,
  );
  expect(main()).toContain("This is the last of 2 checks.");
});

test("a later run opens nothing: its line, which is not the newest, says what broke", async () => {
  const Answer = z.looseObject({ task: z.looseObject({ id: z.string() }) });
  const kept = Answer.parse(taskOf("guarantees-kept"));
  const { findings } = Answer.parse(taskOf("guarantees-broken")).task;
  const broke = { ...kept, task: { ...kept.task, findings } };
  const answers = new Map([[taskPath(kept.task.id), broke]]);

  const say = await open("guarantees-kept");
  openEarlier();
  await say(answers);
  expect(opener().getAttribute("aria-expanded")).toBe("false");
  expect(main()).toContain("1 broke");
  cleanup();
  // The run is the newest thing that happened here.
  await open("guarantees-broken");
  expect(opener().getAttribute("aria-expanded")).toBe("true");
});

test("what the runtime cannot do is drawn off, and no answer of a gate is drawn twice", async () => {
  await open("guarantees-limit");
  openEarlier();
  fireEvent.click(opener());
  for (const name of [
    /^Compare measurements ?: of search-p95$/,
    /^Open in editor ?: the file with the guarantees$/,
  ])
    expect(
      screen.getByRole("button", { name }).getAttribute("aria-disabled"),
    ).toBe("true");
  expect(main()).not.toMatch(/Accept the cost|budget of the task/);
  cleanup();
  await open("guarantees-unmeasured");
  openEarlier();
  fireEvent.click(opener());
  expect(
    screen
      .getByRole("button", { name: /^Measure again ?: search-p95$/ })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});

test("a narrow page has the rows stacked, with what broke first in the head", async () => {
  window.innerWidth = 390;
  await open("guarantees-broken");
  expect(screen.queryByRole("table")).toBeNull();
  expect(main()).toContain("Guarantees1 broke · 5 kept");
  expect(main()).toContain(
    "search-p95BrokeBudget · limit ≤ 43 ms · 41 ms → 53 ms",
  );
});

test("a narrow page has kept ones as one line without a count beside it", async () => {
  window.innerWidth = 390;
  await open("guarantees-kept");
  openEarlier();
  const row = screen
    .getByRole("button", { name: "Each guarantee" })
    .closest("li");
  expect(row?.textContent).toBe("6 guarantees keptEach guarantee");
});

test("a task without any has only a line among its facts", async () => {
  await open("running");
  expect(main()).toContain("GuaranteesNone recorded");
  expect(screen.queryByRole("button", { name: "Each guarantee" })).toBeNull();
});

const SEEDS = new Map<string, (typeof GUARANTEE_STATES)[number][1]>(
  GUARANTEE_STATES,
);

function taskOf(state: string) {
  const seed = SEEDS.get(state);
  if (seed === undefined) throw new Error(`no state ${state}`);
  const path = taskPath(seed.at.slice("tasks/".length));
  return seed.answers.get(path);
}

test("the run stands right after the stage it was a part of", () => {
  const { task } = readTaskAnswer(taskOf("guarantees-limit"));
  const ids = entriesOf(task, "2026-01-15T12:00:00.000Z", [
    visitRows,
    guaranteeRows,
  ]).map((entry) => entry.kind);
  const at = ids.indexOf("guarantees");
  expect(at).toBeGreaterThan(0);
  // The line of who did the work belongs to the visit.
  expect(ids.slice(at - 2, at)).toEqual(["stage", "workers"]);
  expect(ids.slice(at + 1)).not.toContain("stage");
});

test("what somebody did while the stage was at work comes after the run", () => {
  const { task } = readTaskAnswer(taskOf("guarantees-broken"));
  // The stage began 52 minutes ago, and its check ended 3 minutes ago.
  const at = new Date(Date.parse(task.findings?.at ?? "") - 60_000);
  const kinds = entriesOf(
    {
      ...task,
      steppedIn: [{ kind: "rerun", at: at.toISOString(), by: "human" }],
    },
    "2026-01-15T12:00:00.000Z",
    [visitRows, guaranteeRows],
  ).map((entry) => entry.kind);
  expect(kinds.indexOf("guarantees")).toBe(kinds.indexOf("step-in") - 1);
});

test("a finding of a form this page does not know leaves the task readable", () => {
  const answer = z
    .looseObject({ task: z.looseObject({}) })
    .parse(taskOf("guarantees-broken"));
  const { task } = readTaskAnswer({
    ...answer,
    task: { ...answer.task, findings: { of: "another version" } },
  });
  expect(task.id).toBe("t-broke1");
  expect(task.findings).toBeUndefined();
});
