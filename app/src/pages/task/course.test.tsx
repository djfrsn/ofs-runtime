/**
 * What the page of a task says of a delivery, a review and a command, in the frame over its
 * made-up server; its look: `test/browser/next/task-course.test.ts`.
 */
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
import { CourseBody, courseRows } from "./course.tsx";
import { deliveryWords } from "./course-delivery.tsx";
import { reviewWords } from "./course-fold.ts";
import { commandSaid, runWords } from "./course-wait.tsx";
import { readCourseAnswer } from "./depth-reads.ts";
import { readTaskAnswer } from "./reads.ts";
import { entriesOf, gateRows, visitRows } from "./rows.ts";
import { taskPath } from "./seed.ts";
import { COURSE_STATES } from "./seed-course.ts";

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

/** The made-up task of a state and its course, read as the page reads the server's answers. */
function made(id: string) {
  const state = COURSE_STATES.find(([name]) => name === id)?.[1];
  const { at, answers } = state ?? {};
  if (at === undefined || answers === undefined)
    throw new Error(`no state ${id}`);
  const path = taskPath(at.slice("tasks/".length));
  const { task, now } = readTaskAnswer(answers.get(path));
  const course = readCourseAnswer(answers.get(`${path}/course`));
  return { task, now, course };
}

/** The rows of a state, in their order: the kind of each and what says which. */
function rowsOf(id: string) {
  const { task, now, course } = made(id);
  return entriesOf(task, now, [visitRows, gateRows, courseRows(course)]);
}

const said = (id: string) =>
  rowsOf(id).map((row) =>
    row.kind === "stage"
      ? `stage ${row.name}: ${row.words}`
      : row.kind === "course"
        ? `${row.visit.part ?? "course"} ${row.visit.stage}`
        : row.kind,
  );

test.each([
  // Open, its number is said once: at the pull request under the row.
  ["delivered", "DeliverruntimeOpened PR"],
  ["delivered", "#132 Build the search index at night"],
  ["delivered", "StateOpenCI2 of 3 passed"],
  ["delivery-failed", "DeliverruntimeDelivery failed"],
  ["conflict", "Review round 2"],
  ["review-loop", "ReviewChanges requested"],
  ["delivered", "ReviewApproved"],
  ["review-loop", "Review skipped"],
  ["landing", "landing: in the merge queue"],
  ["landing", "Runs again in1m "],
  ["command-ran", "Unit testsruntime38s"],
  // Beside what happened: the facts the course gives.
  [
    "delivered",
    "Target branchmain @ b0b4634CopyCopiedNot copied the target branchCI2/3 checks passed",
  ],
  ["conflict", "MergeConflict resolved"],
  ["review-loop", "Review round3"],
  ["landing", "Runs againin 1m · every 2m"],
  ["landing", "Times outin 1h 3"],
  ["limited", "Waiting forclaude-code has reached its weekly limit until Thu"],
  ["landing-failed", "The landing failed: the merge queue dropped"],
  ["criteria-met", "Started with 3 acceptance criteria"],
  ["criteria-in-force", "Approved 3 acceptance criteria at gate criteria"],
])("%s: the page says “%s”", async (state, words) => {
  await open(state);
  openEarlier();
  const page = main();
  // What a completed task made is in front of its facts.
  fireEvent.click(screen.getByRole("tab", { name: "Metadata" }));
  await pass();
  expect(page + main()).toContain(words);
});

test("AC2: a wait does not say that nothing runs or costs", async () => {
  await open("landing");
  expect(main()).toContain("Runs again in");
  expect(main()).not.toMatch(/no agent is running|costs nothing/i);
});

test("a state of before has no course: its rows are as they were", async () => {
  await open("waiting");
  expect(main()).not.toContain("runtime");
});

test("a delivery and a command take the place of their stage's row, and an agent that had a part in one keeps its line", () => {
  const rows = said("delivered");
  // The runtime did them: one row each, where the stage's own was.
  expect(rows.filter((row) => row.startsWith("stage "))).toEqual([
    "stage implement: Completed in 21m",
    "stage review: Approved",
  ]);
  expect(rows.filter((row) => row === "workers")).toHaveLength(3);
  expect(rows.slice(-3)).toEqual(["worked", "course deliver", "workers"]);
  const worked = rowsOf("delivered").filter((row) => row.kind === "worked");
  expect(worked.map((row) => row.text.split(" ")[0])).toEqual([
    "Worked",
    "Runtime",
    "Worked",
    "Runtime",
  ]);
});

test("each review of several has its line before the rows of its visit, and no row of its own beside them", () => {
  const rows = said("review-loop");
  const first = rows.indexOf("round review");
  expect(rows.slice(first, first + 5)).toEqual([
    "round review",
    "worked",
    "stage review: Changes requested",
    "workers",
    "worked",
  ]);
  expect(rows.filter((row) => row === "round review")).toHaveLength(3);
  expect(rows).toContain("stage review: Review skipped");
  // One review alone has no line.
  expect(said("delivered")).not.toContain("round review");
});

test("a command before a reopened gate says so", () => {
  const parts = (id: string) =>
    rowsOf(id).flatMap((row) => (row.kind === "course" ? [row.visit] : []));
  expect(
    parts("landing-failed").find((part) => part.stage === "land")?.reopened,
  ).toBe("ship");
  expect(
    parts("landing").find((part) => part.stage === "land")?.reopened,
  ).toBeUndefined();
});

test("a delivery that a conflict stopped has the small step after it in its card", () => {
  const { task, now, course } = made("conflict");
  const visit = course.visits.find((one) => one.delivery !== undefined);
  if (visit === undefined) throw new Error("no delivery");
  render(
    <CourseBody
      visit={{ ...visit, followedBy: "Note change" }}
      task={task}
      now={now}
    />,
  );
  expect(document.querySelector(".ofs-body-words")?.textContent).toBe(
    "Conflict with main",
  );
  const more = document.querySelector(".ofs-says-more");
  if (more === null) throw new Error("no card");
  expect(cardOf(more)).toEqual({ "Followed by": "Note change" });
});

test("the words of a delivery, a review and a command", () => {
  const visits = (id: string) => made(id).course.visits;
  const delivery = (id: string, at = 0) =>
    visits(id).filter((visit) => visit.delivery)[at]?.delivery;
  const ok = delivery("delivered");
  const conflict = delivery("conflict");
  const failed = delivery("delivery-failed");
  if (!ok || !conflict || !failed) throw new Error("no delivery");
  expect(deliveryWords(ok, "Completed in 44s")).toBe("Opened PR #132");
  expect(deliveryWords(conflict, "Completed in 1s")).toBe("Conflict with main");
  expect(deliveryWords(failed, "Failed")).toBe("Delivery failed");
  const reviews = visits("review-loop").flatMap((visit) =>
    visit.review ? [reviewWords(visit.review)] : [],
  );
  expect(reviews).toEqual(["Changes requested", "Approved", "Review skipped"]);
  const land = visits("landing-failed").find(
    (visit) => visit.stage === "land",
  )?.command;
  if (!land) throw new Error("no command");
  expect(commandSaid(land, "")).toEqual({
    words: "Succeeded after 4m",
    facts: [{ label: "Runs", value: 3 }],
  });
  // The gate before it is open again: the command did not succeed at what it was for.
  expect(commandSaid(land, "", true).words).toBe("Ended after 4m");
  expect(
    runWords({
      run: 1,
      startedAt: "2026-01-01T00:00:00Z",
      endedAt: "2026-01-01T00:00:02Z",
      exitCode: 75,
      result: "retry",
      durationMs: 2000,
    }),
  ).toBe("exit 75 · retry · 2s");
  // One that ran once: the mark says that it succeeded, and a time only from a second on.
  const once = (result: string, exitCode: number, durationMs: number) => ({
    ...land,
    runs: [
      {
        run: 1,
        startedAt: "2026-01-01T00:00:00Z",
        endedAt: "2026-01-01T00:00:02Z",
        result,
        exitCode,
        durationMs,
      },
    ],
  });
  expect(commandSaid(once("success", 0, 999), "").words).toBe("");
  expect(commandSaid(once("success", 0, 1000), "").words).toBe("1s");
  expect(commandSaid(once("failed", 1, 2000), "")).toMatchObject({
    words: "Failed",
    facts: [{ label: "Exit code" }, { label: "Took", value: "2s" }],
  });
});

test("the time to the next start counts down each second, and what is past is due now", async () => {
  await open("landing");
  const seconds = () =>
    Number(/Runs again in1m (\d+)s/.exec(main() ?? "")?.[1] ?? Number.NaN);
  await pass();
  const before = seconds();
  await pass(2000);
  expect(before - seconds()).toBe(2);
  await pass(75_000);
  expect(main()).toContain("Runs again innow");
});
