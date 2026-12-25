/**
 * What the page of a task says of a delivery, a review and a command, in the frame over its
 * made-up server; its look: `test/browser/next/task-course.test.ts`.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { openEarlier } from "./earlier.testing.ts";
import { CourseBody, courseRows } from "./course.tsx";
import { deliveryWords } from "./course-delivery.tsx";
import { reviewWords } from "./course-fold.ts";
import { commandWords, runWords } from "./course-wait.tsx";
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
  ["delivered", "DeliverruntimeCompleted in 1m · opened PR #132"],
  ["delivered", "Update from main"],
  ["delivered", "Pushed to the task's own branch, now at 7c2e9a1"],
  ["delivered", "Open pull request #132"],
  ["delivered", "example-org/storefront · ofs/t-pull1 → main"],
  ["delivered", "CI checks2/3 checks passed7c2e9a1 · read 4s ago"],
  ["delivery-failed", "DeliverruntimeDelivery failed"],
  ["conflict", "Conflict in 2 files: src/search/index.ts, src/search/swap.ts"],
  ["conflict", "Sent back to implement-worker at Implement"],
  ["conflict", "Review round 2"],
  ["review-loop", "ReviewChanges requested · 3 findings"],
  ["review-loop", "ReviewChanges requestedGPT-5.6 Luna1 blocker3 findings"],
  ["delivered", "ReviewApprovedgpt-terra0 findings"],
  ["review-loop", "Review skipped"],
  ["landing", "landing: in the merge queue"],
  ["landing", "Runs again in1m "],
  ["landing", "No agent is running. Waiting costs nothing."],
  ["command-ran", "Unit testsruntime38s"],
  // Beside what happened: the facts the course gives.
  ["delivered", "Target branchmain @ b0b4634CI2/3 checks passed"],
  ["conflict", "MergeConflict resolved"],
  ["review-loop", "Review round3"],
  ["landing", "Runs againin 1m · every 2m"],
  ["landing", "Times outin 1h 3"],
  ["limited", "Waiting forclaude-code has reached its weekly limit until Thu"],
  ["landing-failed", "the gate ship was opened again"],
  ["landing-failed", "The landing failed: the merge queue dropped"],
])("%s: the page says “%s”", async (state, words) => {
  await open(state);
  openEarlier();
  expect(main()).toContain(words);
});

test("a state of before has no course: its rows are as they were", async () => {
  await open("waiting");
  expect(main()).not.toContain("runtime");
  expect(main()).toContain("Human gateshipafter Review");
});

test("a delivery and a command take the place of their stage's row and its workers", () => {
  const rows = said("delivered");
  // The runtime did them: one row each, where the stage's own and its workers' were.
  expect(rows.filter((row) => row.startsWith("stage "))).toEqual([
    "stage implement: Completed in 21m",
    "stage review: Approved · 0 findings",
  ]);
  expect(rows.filter((row) => row === "workers")).toHaveLength(2);
  expect(rows.slice(-2)).toEqual(["worked", "course deliver"]);
  const worked = rowsOf("delivered").filter((row) => row.kind === "worked");
  expect(worked.map((row) => row.text.split(" ")[0])).toEqual([
    "Worked",
    "Runtime",
    "Worked",
    "Runtime",
  ]);
});

test("each review of several has its line before the rows of its visit, and its card after them", () => {
  const rows = said("review-loop");
  const first = rows.indexOf("round review");
  expect(rows.slice(first, first + 5)).toEqual([
    "round review",
    "worked",
    "stage review: Changes requested · 3 findings",
    "workers",
    "course review",
  ]);
  expect(rows.filter((row) => row === "round review")).toHaveLength(3);
  expect(rows).toContain("stage review: Visit 3 · Review skipped");
  // One review alone has no line.
  expect(said("delivered")).not.toContain("round review");
});

test("a review after a conflict is of its resolution, and a command before a reopened gate says so", () => {
  const parts = (id: string) =>
    rowsOf(id).flatMap((row) => (row.kind === "course" ? [row.visit] : []));
  expect(
    parts("conflict")
      .filter((part) => part.review && part.part === undefined)
      .map((part) => part.resolution ?? false),
  ).toEqual([false, true]);
  expect(
    parts("landing-failed").find((part) => part.stage === "land")?.reopened,
  ).toBe("ship");
  expect(
    parts("landing").find((part) => part.stage === "land")?.reopened,
  ).toBeUndefined();
});

test("a delivery that a conflict stopped names the small step after it too", () => {
  const { task, now, course } = made("conflict");
  const visit = course.visits.find((one) => one.delivery !== undefined);
  if (visit === undefined) throw new Error("no delivery");
  render(
    <CourseBody
      visit={{ ...visit, followedBy: "then Note change" }}
      task={task}
      now={now}
      open={false}
    />,
  );
  expect(document.querySelector(".ofs-body-words")?.textContent).toBe(
    "Update from main · conflict · then Note change",
  );
});

test("the words of a delivery, a review and a command", () => {
  const visits = (id: string) => made(id).course.visits;
  const delivery = (id: string, at = 0) =>
    visits(id).filter((visit) => visit.delivery)[at]?.delivery;
  const ok = delivery("delivered");
  const conflict = delivery("conflict");
  const failed = delivery("delivery-failed");
  if (!ok || !conflict || !failed) throw new Error("no delivery");
  expect(deliveryWords(ok, "Completed in 44s")).toBe(
    "Completed in 44s · opened PR #132",
  );
  expect(deliveryWords(conflict, "Completed in 1s")).toBe(
    "Update from main · conflict",
  );
  expect(deliveryWords(failed, "Failed")).toBe("Delivery failed");
  const reviews = visits("review-loop").flatMap((visit) =>
    visit.review ? [reviewWords(visit.review)] : [],
  );
  expect(reviews).toEqual([
    "Changes requested · 3 findings",
    "Approved · 0 findings",
    "Review skipped",
  ]);
  const land = visits("landing-failed").find(
    (visit) => visit.stage === "land",
  )?.command;
  if (!land) throw new Error("no command");
  expect(commandWords(land, "")).toBe("Succeeded after 4m · ran 3 times");
  // The gate before it is open again: the command did not succeed at what it was for.
  expect(commandWords(land, "", true)).toBe("Ended after 4m · ran 3 times");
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
  expect(commandWords(once("success", 0, 999), "")).toBe("");
  expect(commandWords(once("success", 0, 1000), "")).toBe("1s");
  expect(commandWords(once("failed", 1, 2000), "")).toBe(
    "exit 1 · failed · 2s",
  );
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
