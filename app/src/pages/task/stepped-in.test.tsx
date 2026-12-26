/** What the page of a task says when somebody stepped into it from outside the factory. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cardOf } from "../../kit/card.testing.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { openEarlier } from "./earlier.testing.ts";
import { messageRows } from "./messages.ts";
import { pathOf } from "./path.ts";
import { readTaskAnswer, type TaskData } from "./reads.ts";
import { entriesOf, visitRows } from "./rows.ts";
import { STATES, taskPath } from "./seed.ts";
import { MAP } from "./seed-map.ts";
import { STEP_IN_STATES } from "./seed-stepin.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
}

const main = () => screen.getByRole("main").textContent;
const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

const STEPS = new Map<string, (typeof STEP_IN_STATES)[number][1]>(
  STEP_IN_STATES,
);

/** The made-up task of a state, as the page reads the server's answer. */
function taskOf(state: string): TaskData {
  const seed = STEPS.get(state);
  if (seed === undefined) throw new Error(`no state ${state}`);
  const path = taskPath(seed.at.slice("tasks/".length));
  return readTaskAnswer(seed.answers.get(path)).task;
}

const idsOf = (task: TaskData) =>
  entriesOf(task, "2026-01-15T12:00:00.000Z", [visitRows]).map(
    ({ kind }) => kind,
  );

test.each([
  ["step-in-one", "Reran its checksBySsamWhen20m agonpm test, lint and e2e"],
  ["step-in-one", "Stepped in1 · sam"],
  ["step-in-delegate", "Changed the machine's config"],
  ["step-in-delegate", "Retried the taskByforeman-bot for samWhen9m ago"],
  ["step-in-cancelled", "Cancelled the taskByforeman-bot for samWhen20m ago"],
  ["step-in-note", "NoteByRrelease-deskWhen10m agoTried it on a copy"],
  ["step-in-note", "Stepped inNone · 1 note"],
  [
    "finished-by-hand",
    "Moved it to sam/search-index in example-org/storefront, at commit 9f2c1d7.",
  ],
  ["finished-by-hand", "Finished by hand 2m ago ·9c41e7a"],
  [
    "finished-by-hand",
    "It counts as finished, with help.The task failed: the check unit-tests failed 3 times.",
  ],
  [
    "merged-by-hand",
    "sam merged it by hand. It counts as finished, with help.",
  ],
  ["found-named", "Resolved by the factory · 2m ago"],
  ["found-named", "Its commit message names this task."],
  ["found-named", "HowThe commit names the task"],
  [
    "found-no-change",
    "merging the task's branch changes nothing. It was compared with 9c41e7a.",
  ],
  ["found-no-change", "0 files change"],
  ["step-in-long", "<b>"],
  ["step-in-long", "These are its first words"],
])("%s says: %s", async (state, words) => {
  await open(state);
  openEarlier();
  for (const line of document.querySelectorAll(
    '.ofs-step-in button[aria-expanded="false"]',
  ))
    fireEvent.click(line);
  const page = main();
  // What a completed task made is in front of its facts.
  fireEvent.click(screen.getByRole("tab", { name: "Metadata" }));
  await pass();
  expect(page + main()).toContain(words);
});

test("a note is one line, with who left it, when and its first words in its card, and opens to all of them", async () => {
  await open("step-in-note");
  openEarlier();
  const note = screen.getByRole("button", { name: "Note" });
  expect(note.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector(".ofs-step-in-words")).toBeNull();
  expect(note.closest("li")?.textContent).toBe("Note");
  const card = cardOf(note);
  expect(card["By"]).toContain("release-desk");
  expect(card["When"]).toBe("10m ago");
  expect(card["Words"]).toContain("Tried it on a copy");
  fireEvent.click(note);
  expect(document.querySelector(".ofs-step-in-words")?.textContent).toContain(
    "Tried it on a copy",
  );
});

test("a step-in stands at its time: before the end, or after it", () => {
  const { failureReason: _reason, ...task } = taskOf("finished-by-hand");
  const kinds = idsOf({ ...task, failureReason: "a check failed" });
  const end = kinds.lastIndexOf("event");
  expect(kinds.slice(end)).toEqual(["event", "step-in", "step-in", "resolved"]);
  const early = (task.steppedIn ?? []).map((step) => ({
    ...step,
    at: "2020-01-01T00:00:00.000Z",
  }));
  expect(idsOf({ ...task, steppedIn: early }).slice(0, 2)).toEqual([
    "step-in",
    "step-in",
  ]);
});

/** A message a turn carried as soon as it was sent. */
const message = (id: string, at: string) => ({
  id,
  to: "implement-worker",
  text: "Keep the old index.",
  from: "sam",
  sentAt: at,
  deliveredAt: at,
});

test("a message to a worker and a step-in are rows of one list, each at its time", () => {
  const task = taskOf("step-in-one");
  const [step] = task.steppedIn ?? [];
  if (step === undefined) throw new Error("somebody stepped in");
  const sentAt = (minutes: number) =>
    new Date(Date.parse(step.at) + minutes * 60_000).toISOString();
  const messages = messageRows({
    messages: [message("after", sentAt(1)), message("before", sentAt(-1))],
    reply: { to: "implement-worker" },
    workers: [],
  });
  expect(
    entriesOf(task, "2026-01-15T12:00:00.000Z", [messages])
      .filter(({ kind }) => kind === "message" || kind === "step-in")
      .map(({ id }) => id.split("/").slice(0, 2).join("/")),
  ).toEqual(["message/before", "step-in/0", "message/after"]);
});

test("whoever cancelled a task is on their card, and no second line says it was cancelled", async () => {
  await open("step-in-cancelled");
  expect(main()).not.toContain("Cancelled · ");
});

test("a task nobody stepped into shows nothing of it", async () => {
  for (const state of ["failed", "complete", "running"]) {
    await open(state);
    expect(main()).not.toMatch(/Stepped in|by hand|outside the factory/);
    expect(document.querySelector(".ofs-step-in")).toBeNull();
    cleanup();
  }
});

test("what was left is drawn as text, never as markup", async () => {
  await open("step-in-long");
  for (const line of document.querySelectorAll(
    '.ofs-step-in button[aria-expanded="false"]',
  ))
    fireEvent.click(line);
  expect(document.querySelector(".ofs-step-in b b, .ofs-step-in strong")).toBe(
    null,
  );
  expect(main()).toContain("</b> **");
});

test("the path of a task a person finished still ends at the stage that failed", () => {
  const steps = pathOf(taskOf("finished-by-hand"), MAP);
  expect(steps.at(-1)?.state).toBe("fail");
  expect(steps.filter(({ state }) => state === "fail")).toHaveLength(1);
});

test("a server of an older version, and one that says what the page does not know, show the rest of the task", () => {
  const answer = STATES.failed.answers.get(
    taskPath(STATES.failed.at.slice("tasks/".length)),
  );
  const { task } = readTaskAnswer(answer);
  expect(task.steppedIn).toBeUndefined();
  const odd = readTaskAnswer({
    ...Object(answer),
    task: { ...task, steppedIn: "all", found: { branch: 1 }, stepIns: "x" },
  });
  expect(odd.task).toMatchObject({ id: task.id, status: "failed" });
  expect(odd.task.steppedIn).toBeUndefined();
});
