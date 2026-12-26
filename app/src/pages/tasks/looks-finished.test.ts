import { expect, test } from "vitest";
import { madeUpMatches } from "../../data/made-up-matches.ts";
import { looksFinishedOf } from "./looks-finished.ts";

const [found] = madeUpMatches(1);
const TASK = { id: "t-1", stage: "review", looksFinished: found?.match };

test("the row keeps the task's status, and says how much of its work was found and where", () => {
  expect(looksFinishedOf(TASK, "failed", "Failed")).toEqual({
    mark: "failed",
    state: "Failed, looks finished",
    pill: {
      state: "ok",
      word: "Looks finished",
      detail: "Failed at Review · 7c03e9a on main has 98% of its lines",
    },
    place: { text: "7c03e9a" },
  });
});

test("a task without one is said as before", () => {
  const { looksFinished: _found, ...task } = TASK;
  expect(looksFinishedOf(task, "failed", "Failed")).toBeUndefined();
});
