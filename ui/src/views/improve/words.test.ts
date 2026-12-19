import { expect, test } from "vitest";
import { addressOf, readControls } from "./address.ts";
import { diffLines } from "./diff.tsx";
import { eventLink, leftOut, stamp, tasksLink } from "./words.ts";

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

test("a time is local, to the second; one that cannot be read is shown as given", () => {
  const at = new Date(2026, 2, 2, 9, 5, 4);
  expect(stamp(at.toISOString())).toBe("2026-03-02 09:05:04");
  expect(stamp("")).toBe("");
});

test("a diff with no hunk header is read as one hunk, and a final newline adds no line", () => {
  expect(diffLines("+a\n-b\n c\n\\ No newline at end of file\n")).toEqual([
    { at: 0, kind: "add", text: "+a" },
    { at: 1, kind: "remove", text: "-b" },
    { at: 2, kind: "context", text: " c" },
    { at: 3, kind: "file", text: "\\ No newline at end of file" },
  ]);
  expect(
    diffLines("@@ -1 +1 @@\r\n-x\r\ndiff --git a/y b/y\r\n--- a/y").map(
      (line) => line.kind,
    ),
  ).toEqual(["hunk", "remove", "file", "file"]);
});
