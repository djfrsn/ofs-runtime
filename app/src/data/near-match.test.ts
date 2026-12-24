import { expect, test } from "vitest";
import { madeUpMatches } from "./made-up-matches.ts";
import { branchOf, mostAlike, percentOf } from "./near-match.ts";

test.each([
  [42, 42, 100],
  [41, 42, 98],
  [1999, 2000, 99],
  [26, 42, 62],
  [0, 0, 100],
])("%d of %d lines is %d percent", (matching, total, percent) => {
  expect(percentOf({ matching, total })).toBe(percent);
});

test("a branch the log does not name is said in words", () => {
  expect(branchOf({ branch: "trunk" })).toBe("trunk");
  expect(branchOf({})).toBe("the target branch");
});

test("the most alike is first, then the one found first, then by id", () => {
  const [one] = madeUpMatches(1);
  if (one === undefined) throw new Error("one is made");
  const made = (id: string, matching: number, at: string) => ({
    ...one,
    id,
    match: { ...one.match, matching, at },
  });
  const tasks = [
    made("d", 30, "2026-01-01"),
    made("c", 40, "2026-01-02"),
    made("b", 40, "2026-01-02"),
    made("a", 40, "2026-01-03"),
  ];
  expect(mostAlike(tasks).map(({ id }) => id)).toEqual(["b", "c", "a", "d"]);
});
