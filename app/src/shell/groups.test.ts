/** What the sidebar says of each factory. */
import { expect, test } from "vitest";
import type { OverviewData } from "../data/reads.ts";
import { groupsOf, problemOf, wordsOf, workOf, workWords } from "./groups.ts";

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
  factories: [
    // One runs, one waits to run a command again, and one waits for a merge.
    {
      ...factory("a", 3),
      listed: { running: ["t-3"], retrying: ["t-4"], waiting: ["t-1", "t-5"] },
    },
    { ...factory("b"), listed: { running: [], retrying: [] } },
    // A server that does not say which tasks run.
    factory("c"),
    factory("d"),
  ],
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
  expect(
    groups(STATES).map(({ id, running, waiting, items }) => [
      id,
      running,
      waiting,
      items.flatMap(({ count }) => count?.value ?? []),
    ]),
  ).toEqual([
    ["a", ["t-3"], 3, [4]],
    ["e", [], 0, []],
    ["b", [], 0, []],
    ["c", [], 0, []],
    ["d", [], 0, []],
  ]);
});

test("AC5: over every factory, what waits to run again is counted beside what runs and not among it", () => {
  const factories = DATA.factories.filter(({ listed }) => listed);
  expect(workOf({ ...DATA, factories })).toEqual({
    running: 1,
    waiting: 1,
    onYou: 3,
  });
  // One server that does not say which run: the slots in use are all that is known.
  const machine = { ...DATA.machine, slotsUsed: 2 };
  expect(workOf({ ...DATA, machine }).running).toBe(2);
});

test("a factory is wrong in words or not at all; its icon says what waits there and what is wrong", () => {
  const [a, e, b] = groups(STATES);
  expect(a && problemOf(a)).toBeUndefined();
  expect(b && problemOf(b)).toBe("Can't run here");
  expect(e && wordsOf(e)).toBe("e, Can't be shown");
  // Its two running tasks are not said there.
  expect(a && wordsOf(a)).toBe("a, 3 waiting on you");
  expect(a && wordsOf({ ...a, health: "errors", words: "2 errors" })).toBe(
    "a, 3 waiting on you, 2 errors",
  );
  expect(a && wordsOf({ ...a, waiting: 0 })).toBe("a");
});

test("both counts are said in words, what runs first, and a zero is not", () => {
  expect(workWords(3, 1)).toBe("3 running, 1 waiting on you");
  expect(workWords(3, 0)).toBe("3 running");
  expect(workWords(0, 1)).toBe("1 waiting on you");
  expect(workWords(0, 0)).toBe("");
  expect(workWords(100, 100)).toBe("99+ running, 99+ waiting on you");
});
