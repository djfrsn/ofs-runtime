/** What the page of a task says, in the frame over its made-up server; its look: `test/browser/next/`. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { resolveCommand, shellWord } from "./commands.ts";
import { pathOf } from "./path.ts";
import { readTaskAnswer } from "./reads.ts";
import {
  entriesOf,
  gateRows,
  type Observation,
  observationRows,
  visitRows,
} from "./rows.ts";
import { STATES, taskPath } from "./seed.ts";
import { MAP } from "./seed-map.ts";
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
  ["waiting", "Human gateshipafter Review"],
  [
    "waiting",
    "The gate asksThe review found nothing that blocks. Ship this change?",
  ],
  ["running", "ImplementVisit 2 · Running for 8m"],
  ["queued", "Queued"],
  ["held", "Unit testsHeld before visit 1"],
  ["held", "Factory digest 4be19c → a07d33"],
  [
    "failed",
    "Failed at Unit tests after 3 of 3 attemptsThe check unit-tests failed 3 times. Commits stay on ofs/t-fail1.",
  ],
  [
    "cancelled",
    "Cancelled during ImplementThe work was stopped. Commits stay on ofs/t-stop1.",
  ],
  [
    "resolved",
    "Finished by hand · 2m agosam finished the work in example-org/storefront as c41a9b2. It counts as finished, with help.",
  ],
  ["starting", "Starting at Plan, the first stage of the storefront blueprint"],
  ["resumed", "ImplementRunning for 1m"],
  [
    "queued",
    "The local runner is offline. Queued tasks start as soon as it is back.",
  ],
  ["complete", "Completed in 58m· 5 stages · 2 gates · 5 workers"],
  ["unchanged", "Completed: nothing to changeThe work is on main as 8c1d0e4."],
  ["long-names", "a-task-with-a-name-that-does-not-fit"],
  ["fields-absent", "Not available: the factory's files cannot be read"],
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
  expect(main()).toContain("Deliver: not reached");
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
  expect(fact("Agent time")).toBe("38m");
  cleanup();
  await open("complete");
  expect(fact("Agent time")).toBe("1.4h");
});

test("Metadata: a turn that recorded no time is said, and a task without a turn has no time, not a zero", async () => {
  await open("failed");
  expect(fact("Agent time")).toBe("≥ 34m · one turn recorded no time");
  for (const state of ["queued", "starting"]) {
    cleanup();
    await open(state);
    expect(fact("Agent time")).toBe("None recorded");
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

test("a gate this session may not answer shows the command of the first answer, and one command for a gate of words", async () => {
  await open("waiting-read-only");
  const gate = screen.getByRole("region", { name: /^Human gate: ship/ });
  expect(within(gate).getByRole("radio", { name: "approve" })).toHaveProperty(
    "checked",
    true,
  );
  expect(gate.textContent).toContain("ofs answer g-ship1 approve");
  cleanup();
  await open("fields-absent");
  const plain = screen.getByRole("region", { name: /^Human gate: ship/ });
  expect(within(plain).queryByRole("radiogroup")).toBeNull();
  expect(plain.textContent).toContain("ofs answer g-ship1");
});

test("what is not built is drawn, switched off: no link, and it says so", async () => {
  await open("waiting");
  for (const name of ["When you send", "Add a file"]) {
    const [control] = screen.getAllByRole("button", {
      name: new RegExp(`^${name}`),
    });
    expect(control?.getAttribute("aria-disabled")).toBe("true");
    expect(control?.closest("a")).toBeNull();
  }
  cleanup();
  await open("complete");
  expect(main()).toContain("ScorersNot built yet");
  expect(main()).toContain("SummaryNot built yet");
});

test("a cancelled task has its board's retry, and is not marked resolved from its notice", async () => {
  await open("cancelled");
  const retry = screen.getByRole("button", { name: "Retry from Implement" });
  expect(retry.getAttribute("aria-disabled")).toBeNull();
  expect(screen.queryByRole("button", { name: "Mark resolved" })).toBeNull();
});

test("the pill of a failed task has a round dot, in the head and among the facts, and no other state's has", async () => {
  await open("failed");
  expect(document.querySelectorAll(".kit-pill-dot")).toHaveLength(2);
  cleanup();
  await open("held");
  expect(document.querySelector(".kit-pill-dot")).toBeNull();
});

test("a failed task that is resolved has no way to resolve it again", async () => {
  await open("failed");
  expect(screen.getByRole("button", { name: "Mark resolved" })).toBeTruthy();
  cleanup();
  await open("resolved");
  expect(screen.queryByRole("button", { name: "Mark resolved" })).toBeNull();
  expect(main()).toContain("Finished by hand ·c41a9b2Manual");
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
    "gate",
  ]);
  expect(new Set(entries.map(({ id }) => id)).size).toBe(entries.length);
});

test("the path is the blueprint in its order, with the task's place in it", () => {
  const states = (state: keyof typeof STATES) =>
    pathOf(taskOf(state).task, MAP.blueprint).map(
      ({ name, depth, state: at }) => `${"  ".repeat(depth)}${name} ${at}`,
    );
  expect(states("waiting")).toEqual([
    "Start done",
    "Plan done",
    "approve-plan done",
    "Build done",
    "  Implement done",
    "  Unit tests done",
    "Review done",
    "ship wait",
    "Deliver ahead",
    "End ahead",
  ]);
  expect(states("failed").slice(3, 6)).toEqual([
    "Build fail",
    "  Implement done",
    "  Unit tests fail",
  ]);
  expect(states("running").slice(3, 5)).toEqual([
    "Build done",
    "  Implement run",
  ]);
  expect(states("complete").at(-1)).toBe("End done");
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

test("a task goes by its name, else by its key, else by the first line of its request", () => {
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
  // The key is the name the control room shows, not the request, however long that is.
  expect(words({ ticket: "X-gift" })).toEqual([
    "X-gift",
    `X-gift · ${task.id}`,
  ]);
  expect(words({})).toEqual([request, `${request} · ${task.id}`]);
});

test("a gate that has its stage's name is no second row of the path: the stage's row waits", () => {
  const { task } = taskOf("waiting");
  const blueprint = {
    scopes: [{ name: "root", stages: ["criteria", "implement", "ship"] }],
    stages: MAP.blueprint.stages.slice(0, 3).map((stage, at) => ({
      ...stage,
      kind: "leaf" as const,
      name: ["criteria", "implement", "ship"][at] ?? "",
      gates: [{ name: ["criteria", "review", "ship"][at] ?? "" }],
    })),
  };
  const visit = task.stageVisits[0];
  const gate = task.openGates[0];
  if (visit === undefined || gate === undefined) throw new Error("no gate");
  const at = {
    ...task,
    position: { scopes: [], stage: "ship" },
    stageVisits: ["criteria", "implement", "ship"].map((stage) => ({
      ...visit,
      stage,
    })),
    answeredGates: [],
    openGates: [{ ...gate, stage: "ship", gate: "ship" }],
  };
  expect(
    pathOf(at, blueprint).map(({ name, state }) => `${name} ${state}`),
  ).toEqual([
    "Start done",
    "Criteria done",
    "Implement done",
    // A gate of another name keeps its row, as on the board.
    "review ahead",
    "Ship wait",
    "End ahead",
  ]);
});
