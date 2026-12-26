// @module-tag ordinary
/** What the card of a row says while the row has the focus, over the frame's made-up server. */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { minutesAgo } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  // The test DOM lays nothing out: the list draws the rows that fit a page of this height.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(1800);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(49);
  document.documentElement.style.setProperty("--ofs-size-long-row", "48px");
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(services: Parameters<typeof Shell>[0]["services"]) {
  render(<Shell services={services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./tasks.tsx"));
  await pass();
}

/** Gives a row the focus as the keyboard does, and what its card is then. */
async function cardOf(id: string) {
  const row = screen
    .getByRole("main")
    .querySelector<HTMLElement>(`a[href$="/t-${id}"]`);
  if (row === null) throw new Error(`no row ${id}`);
  await act(async () => row.focus());
  await pass(500);
  const tip = screen.getByRole("tooltip");
  expect(row.getAttribute("aria-describedby")).toBe(tip.id);
  const card = tip.querySelector<HTMLElement>(".ofs-now-card");
  if (card === null) throw new Error("it has a card");
  return card;
}

test("the card of a row names the state of its task, and only what waits on the reader is filled", async () => {
  const server = seededServer("tasks/every-moment");
  if (server === undefined) throw new Error("no such state");
  await open(server.services);
  const cards = [
    [
      "agent",
      /^Agent working 14m Running tests · (?:8|9|\d\d)s ago +Implementer · Opus 5\.6$/,
    ],
    ["quiet", /^Agent quiet 6m Last ran tests .* · turn 21m$/],
    ["check", /^Check running 4\ds browser *$/],
    ["checks", /^Checks running 2m browser 2\/32 of 3 done *$/],
    ["fixing", /^Fixing a failed check 3m browser · attempt 2\/3 .*Opus 5\.6$/],
    ["in-review", /^In review 5m Round 2 +Reviewer · GPT-6\.3 Astra$/],
    ["back", /^Sent back by review 4m 3 points/],
    ["forge", /^GitHub checks 7m +4\/64 of 6 done *$/],
    ["forge-again", /^GitHub check rerunning 2m browser-linux 4\/6/],
    ["land-wait", /^Waiting to land 11m After: Round prices the same way/],
    ["landing", /^Landing 3m Checks on newest main *$/],
    ["landed", /^Landed just now Pushed to main *$/],
    ["machine", /^Waiting for local machine 4m Next: browser *$/],
    [
      "limit",
      /^Usage limit 38m Resumes \d\d:\d\d +Claude Code · weekly limit$/,
    ],
    ["question", /^Waiting on you 6m May a gift message be longer/],
    ["merge", /^Waiting on you 3m Merge the pull request\? *$/],
    ["held", /^Held +No agent is named/],
    ["queued", /^Queued 2m *$/],
    ["offline", /^Queued 9m Runner offline *$/],
    ["failed", /^Failed 2h ago browser · 3\/3 attempts *$/],
    ["cancelled", /^Cancelled yesterday The shop has ratings already +sam$/],
    ["done", /^Completed 3h ago Merged into main *$/],
  ] as const;
  const filled: string[] = [];
  for (const [id, words] of cards) {
    const card = await cardOf(id);
    expect(card.textContent, id).toMatch(words);
    if (card.dataset["tone"] === "you") filled.push(id);
  }
  expect(filled).toEqual(["question", "merge"]);
}, 20_000);

test("an open card is kept current from the server, in its place", async () => {
  const server = seededServer("tasks/every-moment");
  if (server === undefined) throw new Error("no such state");
  const { ask } = server.services;
  const asked: string[] = [];
  const now = {
    now: minutesAgo(0),
    status: "running",
    doing: {
      kind: "checks",
      since: minutesAgo(1),
      name: "unit-tests",
      done: 1,
      of: 2,
    },
  };
  const services = {
    ...server.services,
    ask: async (path: string) => {
      if (!path.endsWith("/now")) return ask(path);
      asked.push(path);
      // The first answer is the state the list has, the next one another.
      return asked.length === 1
        ? new Response("{}", { status: 404 })
        : new Response(JSON.stringify(now));
    },
  };
  await open(services);
  // Nothing is asked of a task nobody looks at.
  expect(asked).toEqual([]);
  const card = await cardOf("agent");
  const tip = screen.getByRole("tooltip");
  expect(asked).toEqual(["/api/task/t-agent/now"]);
  expect(card.textContent).toContain("Agent working");
  await pass(10_000);
  expect(asked).toHaveLength(2);
  expect(screen.getByRole("tooltip")).toBe(tip);
  expect(tip.querySelector(".ofs-now-card")).toBe(card);
  expect(card.textContent).toMatch(/^Checks running 1m unit-tests 1\/2/);
  // One that ended is asked for no more.
  await cardOf("done");
  await pass(15_000);
  expect(asked.filter((path) => path.includes("t-done"))).toEqual([]);
});
