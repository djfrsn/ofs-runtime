// @module-tag ordinary
/** The words of a mark a task was given, and of what a person can try before they give theirs. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

test("a mark says its name, its colour, the commit and why", () => {
  const mark = {
    by: "human",
    mark: "main-checks",
    commit: "0123456789abcdef0123456789abcdef01234567",
  };
  expect(said("mark.given", { ...mark, result: "green" })).toMatch(
    /^Mark main-checks green for commit 0123456\w* · human$/,
  );
  const red = { ...mark, result: "red", reason: "two tests fail" };
  expect(said("mark.given", red)).toMatch(
    /^Mark main-checks red for commit 0123456\w* · two tests fail · human$/,
  );
  expect(rowOf(event("mark.given", red))).toMatchObject({ tone: "plain" });
});

test("what to try is said in the worker's words", () => {
  const text = "Open the menu on a phone";
  expect(said("mark.try_suggested", { visit: 1, text })).toBe(
    `To try once it is released: ${text}`,
  );
});
