/** The rules of a ticket key and of a name, as New task says them before the runtime does. */
import { expect, test } from "vitest";
import { nameProblem, problemsOf, ticketProblem } from "./problems.ts";

test.each([
  "OFS-13",
  "0.2.5-2",
  "X-search_index",
  "#12",
  "CON",
  "t-ABCD",
  "t-abc",
  "a".repeat(64),
])("%s is a ticket key", (key) => {
  expect(ticketProblem(key)).toBeUndefined();
});

test.each([
  ["a".repeat(65), /at most 64 characters; this one has 65/],
  ["a b", /letters, digits/],
  ["a/b", /letters, digits/],
  [".a", /begin with a dot/],
  ["a..b", /two dots/],
  ["CON.1", /device name/],
  ["com1.x", /device name/],
  ["t-k3m9qa", /shaped like a task id/],
])("%s is refused as a ticket key", (key, why) => {
  expect(ticketProblem(key)).toMatch(why);
});

test("a name is one line of at most 100 characters", () => {
  expect(nameProblem("")).toBeUndefined();
  expect(nameProblem("é".repeat(100))).toBeUndefined();
  expect(nameProblem("🏭".repeat(100))).toBeUndefined();
  expect(nameProblem("x".repeat(101))).toMatch(/this one has 101/);
  expect(nameProblem("a\u0007b")).toMatch(/one line of plain text/);
  expect(nameProblem("a\u2028b")).toMatch(/one line of plain text/);
});

test("the space around a field is not part of it", () => {
  expect(problemsOf({ ticket: " OFS-13 ", name: "\t" })).toEqual({
    ticket: undefined,
    name: undefined,
  });
  expect(problemsOf({ ticket: " a/b ", name: "" }).ticket).toMatch(/letters/);
});
