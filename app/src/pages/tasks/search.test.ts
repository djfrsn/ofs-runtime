/** What a search of tasks finds for what is typed. */
import { expect, test } from "vitest";
import { searchFor } from "./search.ts";

const STUCK = "t-wj6k2p\nx-stuck-review\nend a review loop that is stuck";
const FAST = "t-5hq8rd\nx-fast-pages\nmake every page fast, part 5";

const found = (typed: string) => [STUCK, FAST].filter(searchFor(typed));

test("each word is found by itself, in any order, and a hyphen, an underscore and a space are alike", () => {
  for (const typed of [
    "stuck review",
    "review stuck",
    "stuck-review",
    "stuck_review",
    "stuck- review",
    "  STUCK   rev ",
  ])
    expect(found(typed), typed).toEqual([STUCK]);
  expect(found("stuck pages")).toEqual([]);
});

test("nothing but spaces and hyphens asks for nothing", () => {
  expect(found("")).toEqual([STUCK, FAST]);
  expect(found(" - ")).toEqual([STUCK, FAST]);
});

test("a phrase in quotation marks is found only as it is written", () => {
  expect(found('"Review loop"')).toEqual([STUCK]);
  expect(found("“review loop”")).toEqual([STUCK]);
  expect(found('"loop review"')).toEqual([]);
  expect(found('"stuck review"')).toEqual([]);
  // One thing of a task ends where the next begins.
  expect(found('"review end"')).toEqual([]);
  // A phrase beside words, and one that is still being typed.
  expect(found('stuck "review loop"')).toEqual([STUCK]);
  expect(found('pages "review loop"')).toEqual([]);
  expect(found('"review lo')).toEqual([STUCK]);
});

test("a task id and its start find the task, and not one that holds their letters apart", () => {
  expect(found("t-wj6k2p")).toEqual([STUCK]);
  expect(found("T-wj6")).toEqual([STUCK]);
  expect(["t-abcd\nwj6 at last"].filter(searchFor("t-wj6"))).toEqual([]);
});

test("words typed with a hyphen stand side by side, whatever parts them in the task", () => {
  const plain = "t-abcd\nfix the stuck review";
  expect([STUCK, plain].filter(searchFor("stuck-review"))).toEqual([
    STUCK,
    plain,
  ]);
  expect(found("stuck-loop")).toEqual([]);
});
