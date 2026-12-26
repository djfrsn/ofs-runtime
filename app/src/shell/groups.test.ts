/** What the sidebar says of each factory. */
import { expect, test } from "vitest";
import type { OverviewData } from "../data/reads.ts";
import { groupsOf, noteOf, wordsOf } from "./groups.ts";

const factory = (id: string, openGates = 0) => ({ id, name: id, openGates });
const gate = (id: string, of: string, taskId: string) => ({
  id,
  factory: { id: of, name: of },
  taskId,
  taskTitle: "",
});

const DATA: OverviewData = {
  machine: { slotsUsed: 0, limit: 4, runtimeAlive: true },
  // Two gates of one task and one of another: two tasks wait.
  gates: [
    gate("g1", "a", "t-1"),
    gate("g2", "a", "t-1"),
    gate("g3", "a", "t-2"),
  ],
  factories: [factory("a", 3), factory("b"), factory("c"), factory("d")],
  problems: [{ id: "e", name: "e", message: "Its state cannot be read" }],
};

const STATES = [
  { id: "a", branch: "main", errors: 0, canRun: true },
  { id: "e", errors: 0, canRun: true },
  { id: "b", branch: "next", errors: 0, canRun: false },
  { id: "c", errors: 1, canRun: false },
  { id: "d", branch: "main", errors: 120, canRun: false },
];

const groups = (states: typeof STATES | undefined) =>
  groupsOf({
    data: DATA,
    states,
    viewed: "a",
    proposals: 4,
    pluginPages: [],
    shows: () => true,
  });

test("the groups are in the registry's order, each with the state the server gave", () => {
  expect(
    groups(STATES).map(({ id, health, words, branch }) => [
      id,
      health,
      words,
      branch,
    ]),
  ).toEqual([
    ["a", "ok", "Can run here", "main"],
    ["e", "hidden", "Can't be shown", null],
    ["b", "cannot-run", "Can't run here", "next"],
    ["c", "errors", "1 error", null],
    ["d", "errors", "99+ errors", "main"],
  ]);
});

test("until the server has said, a group has no state and no branch, in the overview's order", () => {
  expect(
    groups(undefined).map(({ id, health, branch }) => [id, health, branch]),
  ).toEqual([
    ["a", "unknown", undefined],
    ["b", "unknown", undefined],
    ["c", "unknown", undefined],
    ["d", "unknown", undefined],
    ["e", "hidden", undefined],
  ]);
});

test("tasks that wait are counted once each, and proposals only in the factory the reader is in", () => {
  const counts = groups(STATES).map(({ items }) =>
    items
      .filter(({ count }) => count)
      .map(({ id, count }) => [id, count?.value]),
  );
  expect(counts).toEqual([
    [
      ["tasks", 2],
      ["improvement", 4],
    ],
    [],
    [],
    [],
    [],
  ]);
});

test("the end of a head says what waits, else what is wrong, else nothing", () => {
  const [a, e, b] = groups(STATES);
  expect(a && noteOf(a)).toEqual({ waiting: "3 waiting", problem: undefined });
  expect(b && noteOf(b)).toEqual({
    waiting: undefined,
    problem: "Can't run here",
  });
  expect(e && wordsOf(e)).toBe("e, Can't be shown");
  expect(a && wordsOf(a)).toBe("a, 3 waiting");
  expect(
    a && wordsOf({ ...a, gates: 2, health: "errors", words: "2 errors" }),
  ).toBe("a, 2 waiting, 2 errors");
  expect(a && wordsOf({ ...a, gates: 0 })).toBe("a");
});
