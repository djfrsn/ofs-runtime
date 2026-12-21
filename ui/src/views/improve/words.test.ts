// @vitest-environment node
import { expect, test } from "vitest";
import { addressOf, readControls } from "./controls.ts";
import { eventLink, leftOut, tasksLink } from "./words.ts";

test("the address holds the factory and the proposal, and drops what is empty", () => {
  expect(addressOf({ factory: "", proposal: "" })).toBe("#/improve");
  expect(addressOf({ factory: "f 1", proposal: "" })).toBe(
    "#/improve?factory=f+1",
  );
  expect(addressOf({ factory: "f-1", proposal: "p-1" })).toBe(
    "#/improve?factory=f-1&proposal=p-1",
  );
  expect(readControls(new URLSearchParams("factory=f+1&x=y"))).toEqual({
    factory: "f 1",
    proposal: "",
  });
});

test("links to the tasks and to an event encode every id", () => {
  expect(tasksLink(["t-a", "t-b"])).toBe("#/tasks?ids=t-a%2Ct-b");
  expect(eventLink("t/../x", "e-1?y")).toBe("#/task/t%2F..%2Fx/e-e-1%3Fy");
});

test("what was left out is said in words, or not at all", () => {
  expect(leftOut({ used: 0, beforeSince: 0, otherTasks: 0 })).toBeNull();
  expect(leftOut({ used: 1, beforeSince: 0, otherTasks: 2 })).toBe(
    "Left out: 1 signal used by a merged or dismissed proposal, 2 signals of other tasks.",
  );
});
