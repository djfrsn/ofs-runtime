/** What the page of a task says, in the frame over its made-up server; its look: `test/browser/next/`. */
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
import { nowWords } from "../../data/doing.ts";
import { Doing } from "../../data/doing-facts.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { resolveCommand, shellWord } from "./commands.ts";
import { readTaskAnswer } from "./reads.ts";
import {
  entriesOf,
  gateRows,
  type Observation,
  observationRows,
  visitRows,
} from "./rows.ts";
import { STATES, taskPath } from "./seed.ts";
import { BENCH } from "./task.bench.ts";
import { durationText, knownAs, nameOf } from "./words.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main").textContent;

/** The made-up task of a state, read as the page reads the server's answer. */
function taskOf(state: keyof typeof STATES) {
  const { at, answers } = STATES[state];
  return readTaskAnswer(answers.get(taskPath(at.slice("tasks/".length))));
}

test.each([
  ["waiting", "Ship this change?Waiting 12m"],
  ["waiting", "ContextThe review found nothing that blocks."],
  ["running", "ImplementVisit 2Agent working   8m"],
  ["queued", "Queued"],
  ["held", "Unit testsHeld before visit 1"],
  ["held", "4be19c · older than the present files (a07d33)"],
  [
    "failed",
    "unit-tests failed in Unit tests9m agoDetailsReasonThe check unit-tests failed 3 times.",
  ],
  [
    "cancelled",
    "Cancelled during Implement by samThe work was stopped. Commits stay on ofs/t-stop1.",
  ],
  [
    "resolved",
    "Finished by hand · 2m agosam finished the work in example-org/storefront as c41a9b2. It counts as finished, with help.",
  ],
  ["starting", "Starting at Plan, the first stage of the storefront blueprint"],
  ["resumed", "ImplementRunning   12m"],
  ["queued", "Queued Runner offline"],
  ["complete", "Completed in 58m"],
  ["unchanged", "Completed: nothing to changeThe work is on main as 8c1d0e4."],
  ["long-names", "a-task-with-a-name-that-does-not-fit"],
  // Its server says neither the blueprint nor what is ahead: the path is what ran.
  ["fields-absent", "Unit tests: passed"],
  ["no-such-task", "There is no task t-none."],
  ["loading", "Loading the task"],
])("%s says: %s", async (state, words) => {
  await open(state);
  expect(main()).toContain(words);
});

test("a stage the task has not started is in the overview and not among what happened", async () => {
  await open("waiting");
  const listed = screen.getByRole("list", {
    name: "What happened, stage by stage",
  }).textContent;
  expect(listed).not.toMatch(/Deliver:|not started/i);
  expect(main()).toContain("Deliver: ahead");
});

test.each([...BENCH.keys()])("%s says task and never run", async (state) => {
  await open(state);
  // A stage runs, and a task is never called a run. The choice of how far an answer sends its
  // task says what runs, in the verb, and is read in its own tests (`run-until.test.tsx`); so
  // does the card of a checkpoint (`checkpoints.test.tsx`).
  const page = screen.getByRole("main").cloneNode(true);
  if (!(page instanceof HTMLElement)) throw new Error("no page");
  for (const said of page.querySelectorAll(
    '[aria-label="Then run until"], [aria-label^="Reached checkpoint"]',
  ))
    said.remove();
  expect(page.textContent).not.toMatch(/\b(?<!has )runs?\b(?! again)/);
});

/** What the Metadata says under a label; nothing where it has no such row. */
const fact = (label: string) =>
  screen.getByText(label, { selector: "dt" }).nextElementSibling?.textContent;

test("Metadata: the agent time stands after the cost, in minutes under an hour and in hours above", async () => {
  await open("running");
  const labels = [...document.querySelectorAll("dt")].map(
    (label) => label.textContent,
  );
  expect(labels[labels.indexOf("Cost so far") + 1]).toBe("Agent time");
  // The turns that ended, and the 8 minutes of the one that runs.
  expect(fact("Agent time")).toBe("46m 00s");
  cleanup();
  await open("complete");
  fireEvent.click(screen.getByRole("tab", { name: "Metadata" }));
  expect(fact("Agent time")).toBe("1.4h");
});

test("Metadata: a turn that recorded no time is said, and a task without a turn has no row, not a zero", async () => {
  await open("failed");
  expect(fact("Agent time")).toBe("≥ 34m · one turn recorded no time");
  for (const state of ["queued", "starting"]) {
    cleanup();
    await open(state);
    expect(screen.queryByText("Agent time", { selector: "dt" })).toBeNull();
  }
});

test("the name of the task is the page's heading, under the way back to the tasks", async () => {
  await open("waiting");
  const name = screen.getByRole("heading", { level: 1, name: "search-index" });
  expect(name.getAttribute("title")).toBe(
    "search-index · X-search-index · t-wait1",
  );
  const back = within(screen.getByRole("main")).getByRole("link", {
    name: "Tasks",
  });
  expect(back.getAttribute("href")).toBe("/storefront-00000001/tasks");
});

test("a gate this session may not answer shows the command of each answer, and one command for a gate of words", async () => {
  await open("waiting-read-only");
  const gate = screen.getByRole("region", { name: /^Human gate: ship/ });
  fireEvent.click(within(gate).getByRole("button", { name: "Terminal" }));
  expect(gate.textContent).toContain("ofs answer g-ship1 approve");
  cleanup();
  await open("fields-absent");
  const plain = screen.getByRole("region", { name: /^Human gate: ship/ });
  fireEvent.click(within(plain).getByRole("button", { name: "Terminal" }));
  expect(plain.querySelectorAll(".kit-command")).toHaveLength(1);
  expect(plain.textContent).toContain("ofs answer g-ship1");
});

test("a cancelled task has its board's retry, at its notice and at its box, and is not marked resolved", async () => {
  await open("cancelled");
  const retries = screen.getAllByRole("button", {
    name: "Retry from Implement",
  });
  expect(retries.map((one) => one.getAttribute("aria-disabled"))).toEqual([
    null,
    null,
  ]);
  expect(screen.queryByRole("button", { name: "Mark resolved" })).toBeNull();
});

test("the pill of a state has a dot, in the head and among the facts, and that of a held task its mark", async () => {
  await open("failed");
  expect(document.querySelectorAll(".kit-pill-dot")).toHaveLength(2);
  cleanup();
  await open("held");
  expect(document.querySelector(".kit-pill-dot")).toBeNull();
});

test("a failed task asks with its two answers, and the stage that failed is open with a line for each attempt", async () => {
  await open("failed");
  const answers = document.querySelectorAll(
    ".ofs-question-answers .kit-button",
  );
  expect([...answers].map((one) => one.textContent)).toEqual([
    "Mark resolved",
    "Retry",
  ]);
  expect(document.querySelectorAll(".ofs-stage-attempt")).toHaveLength(3);
});

test("a failed task that is resolved has no way to resolve it again", async () => {
  await open("failed");
  expect(screen.getByRole("button", { name: "Mark resolved" })).toBeTruthy();
  cleanup();
  await open("resolved");
  expect(screen.queryByRole("button", { name: "Mark resolved" })).toBeNull();
  expect(main()).toContain("Finished by hand 2m ago ·c41a9b2Person: sam");
});

test("what happened takes rows from more than one source, each at its own time", () => {
  const { task, now } = taskOf("waiting");
  const seen: Observation[] = [
    {
      id: "c1",
      plugin: "ci-watch",
      // Between the end of the plan and the start of the work.
      at: new Date(Date.parse(task.createdAt) + 8 * 60_000).toISOString(),
      tone: "bad",
      text: "CI failed on main",
    },
  ];
  const entries = entriesOf(task, now, [
    visitRows,
    gateRows,
    observationRows(seen),
  ]);
  const order = entries.map((entry) =>
    entry.kind === "stage" || entry.kind === "answered"
      ? `${entry.kind} ${entry.name}`
      : entry.kind === "event"
        ? `event from ${entry.from}`
        : entry.kind,
  );
  expect(order).toEqual([
    "worked",
    "stage plan",
    "workers",
    "answered approve-plan",
    "event from ci-watch",
    "worked",
    "stage implement",
    "workers",
    "worked",
    "stage unit-tests",
    "workers",
    "worked",
    "stage review",
    "workers",
  ]);
  expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
});

test("a duration has its two largest parts, and no part that is nothing", () => {
  expect(
    [45_000, 242_000, 720_000, 4_320_000, 3_600_000, -5].map(durationText),
  ).toEqual(["45s", "4m 2s", "12m", "1h 12m", "1h", "0s"]);
});

test("a command quotes what a shell would split", () => {
  expect(shellWord("c41a9b2")).toBe("c41a9b2");
  expect(shellWord("it's done")).toBe(`'it'\\''s done'`);
  expect(resolveCommand("t-1", "", "")).toBe("ofs resolve t-1 --note '…'");
  expect(resolveCommand("t-1", " merged by hand ", " abc ")).toBe(
    "ofs resolve t-1 --commit abc --note 'merged by hand'",
  );
});

test("a task goes by its title, else by the first line of its request, and is known by its ticket too", () => {
  const { task } = taskOf("waiting");
  const request = "Add a field to the form and keep the old one working";
  const words = (known: { name?: string; ticket?: string }) => {
    const { name: _name, ticket: _ticket, ...bare } = task;
    const one = { ...bare, title: request, ...known };
    return [nameOf(one), knownAs(one)];
  };
  expect(words({ name: "gift", ticket: "X-gift" })).toEqual([
    "gift",
    `gift · X-gift · ${task.id}`,
  ]);
  expect(words({ ticket: "X-gift" })).toEqual([
    request,
    `${request} · X-gift · ${task.id}`,
  ]);
  expect(words({})).toEqual([request, `${request} · ${task.id}`]);
});

test("the stage a task is in says what happens now, in the words of its card in the list", async () => {
  const server = seededServer("task/running");
  if (server === undefined) throw new Error("no such state");
  const { ask } = server.services;
  const now = {
    now: minutesAgo(0),
    status: "running",
    doing: {
      kind: "checks",
      since: minutesAgo(2),
      name: "browser",
      done: 2,
      of: 3,
    },
  };
  const services = {
    ...server.services,
    ask: async (path: string) =>
      path === "/api/task/t-run1/now"
        ? new Response(JSON.stringify(now))
        : ask(path),
  };
  render(<Shell services={services} />);
  await act(() => import("./task.tsx"));
  await pass();
  const task = { status: "running", stage: "implement" } as const;
  const words = nowWords(
    { ...task, doing: Doing.parse(now.doing) },
    minutesAgo(0),
  );
  expect(words.state).toBe("Checks running");
  expect(main()).toContain(`ImplementVisit 2${words.state}`);
  expect(main()).not.toContain("2 of 3 done");
  const line = document.querySelector(".ofs-stage-row .ofs-stage-said");
  if (line === null) throw new Error("no line");
  expect(cardOf(line)).toMatchObject({ Check: "browser", Done: "2 of 3" });
});

test("the page says who started the task with the mark of its kind, wherever it says so", async () => {
  await open("running");
  const marks = screen
    .getByRole("main")
    .querySelectorAll("[data-start=person]");
  // Among its facts; the chip after its state has the name alone.
  expect(marks).toHaveLength(1);
  expect(main()).toContain("Started byPerson: sam · CLI");
  cleanup();
  await open("queued");
  expect(
    screen.getByRole("main").querySelectorAll("[data-start=automation]"),
  ).toHaveLength(1);
  expect(main()).toContain("Automation: nightly-issues · issue 214");
});
