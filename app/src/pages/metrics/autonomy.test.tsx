/** The words of the section "Done autonomously", and what it says over the made-up server. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import {
  actsNote,
  chartDays,
  chartUnder,
  countedOf,
  farText,
  fewWords,
  NEEDED_KINDS,
  nobodyWords,
} from "./autonomy-words.ts";
import type { DayData } from "./reads.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`metrics/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./metrics.tsx"));
  await pass();
  return server;
}

const tile = (name: string) => {
  const found = screen
    .getAllByRole("group", { name })
    .find((one) => one.classList.contains("ofs-autonomy-tile"));
  // What stands after the button that says what the number means.
  return found?.textContent.split(`About ${name}`)[1];
};
const card = (name: string) => screen.getByRole("region", { name });
const rows = (name: string) =>
  within(screen.getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((row) => [...row.children].map((cell) => cell.textContent));

const named = (name: string, value: number, tasks: string[] = ["t-1"]) => ({
  name,
  value,
  tasks,
});

test("the kinds the server names come together as the design's rows, most first", () => {
  const counted = countedOf(NEEDED_KINDS, [
    named("take", 2, ["t-1", "t-2"]),
    named("push", 1, ["t-2"]),
    named("limit", 1),
    named("rerun", 1),
    named("of-a-later-server", 9),
  ]);
  expect(counted.map(({ id, count }) => [id, count])).toEqual([
    ["took", 3],
    ["limit", 1],
    ["rerun", 1],
    ["retried", 0],
    ["merge", 0],
  ]);
  expect(counted[0]?.tasks).toEqual(["t-1", "t-2"]);
});

test("a few acts are named, and more are so many for each task", () => {
  const kinds = countedOf(NEEDED_KINDS, [
    named("retried", 2),
    named("merge", 1),
  ]);
  expect(actsNote(3, 0.1, kinds)).toBe("2 retried · 1 merged by hand");
  expect(actsNote(4, 0.125, kinds)).toBe("0.13 per task");
  expect(actsNote(0, 0, kinds)).toBe("0.00 per task");
  expect(actsNote(4, null, [])).toBe("");
});

test("too few tasks: how many, when, and how far one moves the share", () => {
  expect(fewWords(7, "last 7 days")).toEqual({
    lead: "7 tasks ended in the last 7 days.",
    text: "Too few for these shares to mean much: one task moves Done autonomously by 14 points.",
  });
  expect(fewWords(1, "today").lead).toBe("1 task ended today.");
  expect(fewWords(9, "all time").lead).toBe("9 tasks ended in all.");
});

test("nobody was needed: what ended, and the failed ones that were left", () => {
  expect(nobodyWords(33, 0, "today")).toEqual({
    title: "It didn’t need you today",
    text: "33 tasks ended.",
  });
  expect(nobodyWords(33, 1, "all time")).toEqual({
    title: "It has never needed you",
    text: "33 tasks ended. The 1 that failed was left as it was; retrying it would count here.",
  });
  expect(nobodyWords(33, 2, "last 30 days").text).toContain(
    "The 2 that failed were left as they were",
  );
});

test("how far a count is from the one before", () => {
  expect([farText(6, 11), farText(19, 8), farText(2, 2)]).toEqual([
    "−5",
    "+11",
    "",
  ]);
});

const daysFrom = (first: string, count: number): DayData[] =>
  Array.from({ length: count }, (_, at) => ({
    day: new Date(Date.parse(`${first}T00:00:00Z`) + at * 86_400_000)
      .toISOString()
      .slice(0, 10),
    tasks: at % 2,
    hands: at,
    cleanWeek: 0.5,
  }));
const ticks = (first: string, count: number) =>
  chartDays(daysFrom(first, count), undefined).flatMap(({ tick }) =>
    tick === undefined ? [] : [tick],
  );

test("the days a chart names, by how many it has", () => {
  expect(ticks("2025-12-17", 7)[0]).toBe("Wed Dec 17");
  expect(ticks("2025-12-10", 14)[0]).toBe("Wed 10");
  expect(ticks("2025-11-24", 30)).toEqual([
    "Dec 1",
    "Dec 8",
    "Dec 15",
    "Dec 22",
  ]);
  expect(ticks("2025-09-25", 90)).toEqual([
    "Oct 1",
    "Oct 15",
    "Nov 1",
    "Nov 15",
    "Dec 1",
    "Dec 15",
  ]);
  expect(ticks("2025-06-20", 365)).toEqual([
    "Jul 2025",
    "Oct 2025",
    "Jan 2026",
    "Apr 2026",
  ]);
  expect(ticks("2022-06-20", 1000)).toEqual([
    "Jan 2023",
    "Jan 2024",
    "Jan 2025",
  ]);
});

test("a day of the period before that had no task has no share either", () => {
  const days = daysFrom("2025-12-10", 3);
  expect(chartDays(days, days.slice(0, 2)).map(({ before }) => before)).toEqual(
    [null, 0.5, null],
  );
});

test("the line under the chart says which days it leaves out", () => {
  const days = daysFrom("2025-12-10", 4);
  expect(chartUnder(days, false)).toBe(
    "Days with no tasks leave a gap in the line. 2 of these 4 days had none.",
  );
  expect(chartUnder(days, true)).toContain("fewer than 30 tasks");
  expect(chartUnder(days.slice(1, 2), false)).toContain("seven days");
});

test("the four numbers of a range, and the rows behind them", async () => {
  await open("ninety-days");
  expect(tile("Done autonomously")).toBe("64%268 of 420 tasks that ended");
  expect(tile("Needed you")).toBe("640.15 per task");
  expect(tile("You steered")).toBe("Not counted410.10 per task");
  expect(tile("Mean work between interrupts")).toBe(
    "6.6tasks in between · higher is better",
  );
  expect(rows("What it needed you for")).toEqual([
    ["Retried a failed task", "", "21", "0.05"],
    ["Answered a limit", "", "18", "0.04"],
    ["Merged by hand", "", "16", "0.04"],
    ["Took the work over", "", "9", "0.02"],
  ]);
  expect(
    within(card("What it needed you for"))
      .getByRole("link", { name: "21" })
      .getAttribute("href"),
  ).toContain("/tasks?ids=");
});

test("what QA sent back has no number, and its link is off", async () => {
  await open("ninety-days");
  const returned = card("Returned by QA");
  expect(returned.textContent).toContain("–");
  expect(returned.textContent).not.toMatch(/\d/);
  expect(
    within(returned)
      .getByRole("button", { name: "All in QA cycles" })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});

test("too few tasks: the note leads to a wider range, and no count is divided", async () => {
  await open("too-few");
  const more = screen.getByRole("link", { name: "Show the last 90 days" });
  expect(more.getAttribute("href")).not.toContain("range=7d");
  expect(tile("Needed you")).toBe("21 retried · 1 merged by hand");
  expect(rows("How you steered")).toEqual([
    ["Sent back at a gate", "", "1", ""],
    ["Cancelled", "", "0", ""],
    ["Messaged a running worker", "", "0", ""],
  ]);
});

test("nobody was needed: it says so, and what failed was left", async () => {
  await open("nobody-needed");
  expect(tile("Needed you")).toBe("0No one had to step in");
  expect(tile("Done autonomously")).toBe(
    "94%31 of 33 tasks that ended · 2 failed and were left",
  );
  expect(card("What it needed you for").textContent).toContain(
    "It didn’t need you in the last 30 days",
  );
});

test("compared: each number says how far it is from before, and steering does not", async () => {
  await open("better");
  expect(tile("Done autonomously")).toBe(
    "71%↑ up 13 pts104 of 146 tasks that ended · was 58%",
  );
  expect(tile("Needed you")).toBe("17↓ down 140.12 per task · was 31");
  expect(tile("You steered")).toBe("Not counted15was 12 · not compared");
  expect(tile("Mean work between interrupts")).toBe(
    "8.6↑ up 4.1tasks in between · was 4.5",
  );
  expect(rows("What it needed you for").map((row) => row[3])).toEqual([
    "−5",
    "−4",
    "−3",
    "−2",
  ]);
});

test("the comparison is turned on beside the range and kept in the address", async () => {
  const server = await open("ninety-days");
  await act(async () => {
    screen.getByRole("button", { name: "Compare" }).click();
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(server.services.addresses.current()).toContain("compare=previous");
  expect(
    screen.getByRole("button", { name: "Compared with previous 90 days" }),
  ).toBeDefined();
});

test("all time has nothing to be compared with", async () => {
  await open("all-time");
  expect(
    screen
      .getByRole("button", { name: "Compare" })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});

test("a server that does not say it: not recorded, and never a zero", async () => {
  await open("fields-absent");
  for (const name of [
    "Needed you",
    "You steered",
    "Mean work between interrupts",
  ])
    expect(tile(name)).toContain("Not recorded");
  expect(card("How you steered").textContent).not.toMatch(/\d/);
  expect(
    card("Done autonomously and times it needed you, by day").textContent,
  ).toContain("This server does not say the numbers of each day.");
});
