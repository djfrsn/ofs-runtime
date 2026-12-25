import { expect, test } from "vitest";
import {
  aboutTime,
  commandOf,
  costWords,
  type EarlierData,
  estimateOf,
  formulaWords,
  noteWords,
} from "./estimate.ts";

const cell = (
  configuration: string,
  task: string,
  costUsd: number | null,
  durationMs: number | null = 60_000,
) => ({
  configuration,
  task,
  trials: 2,
  durationMs,
  costReported: costUsd === null ? 0 : 2,
  costUsd,
});

const EARLIER: EarlierData = {
  runs: 1,
  cells: [cell("a", "one", 0.5), cell("a", "two", null), cell("b", "one", 1)],
};

const plan = (tasks: string[], configurations: string[], trials = 1) => ({
  tasks,
  configurations,
  trials,
});

test("the trials are every task under every configuration, times the trials of each", () => {
  expect(estimateOf(plan(["one", "two"], ["a", "b"], 3), EARLIER).trials).toBe(
    12,
  );
  expect(estimateOf(plan([], ["a"], 3), EARLIER).trials).toBe(0);
});

test("the cost sums only what earlier trials reported, and says how many pairs it leaves out", () => {
  const all = estimateOf(plan(["one", "two"], ["a", "b"], 2), EARLIER);
  expect(all.costUsd).toBeCloseTo(3);
  expect(all.unpriced).toBe(2);
  expect(costWords(all)).toBe("≥ $3.00 local estimate");
  expect(noteWords(all, 1)).toContain(
    "leaves out 2 of 4 pairs of a task and a configuration",
  );
  const none = estimateOf(plan(["two"], ["a"]), EARLIER);
  expect(none.costUsd).toBeNull();
  expect(costWords(none)).toBe("No estimate");
  expect(noteWords(none, 1)).toContain("No estimate of the cost");
});

test("a time is given only when every pair ran before", () => {
  expect(estimateOf(plan(["one"], ["a", "b"], 2), EARLIER).durationMs).toBe(
    240_000,
  );
  const partly = estimateOf(plan(["one", "two"], ["a", "b"]), EARLIER);
  expect(partly.durationMs).toBeNull();
  expect(partly.untimed).toBe(1);
  expect(noteWords(partly, 1)).toContain(
    "No estimate of the time: 1 pair has not run before.",
  );
});

test("without an earlier run, and without an answer, nothing is estimated", () => {
  for (const earlier of [undefined, { runs: 0, cells: [] }]) {
    const estimated = estimateOf(plan(["one"], ["a"]), earlier);
    expect(estimated).toMatchObject({ costUsd: null, durationMs: null });
    expect(noteWords(estimated, 0)).toContain(
      "No estimate: this suite has not run on this machine",
    );
  }
  expect(noteWords(estimateOf(plan([], []), EARLIER), 1)).toBe(
    "Pick at least one task and one configuration.",
  );
});

test("a time is said as the board says one", () => {
  expect(aboutTime(7_800_000)).toBe("~2h 10m");
  expect(aboutTime(38 * 60_000)).toBe("~38m");
  expect(aboutTime(12_000)).toBe("~12s");
  expect(aboutTime(100)).toBe("~1s");
});

test("the formula counts in the board's words", () => {
  expect(formulaWords(plan(["one", "two"], ["a"], 2))).toBe(
    "2 tasks × 1 config × 2",
  );
});

test("the command names only what narrows the suite, and quotes what a shell would split", () => {
  const all = { tasks: 2, configurations: 2 };
  expect(
    commandOf("shop-1", "smoke", plan(["one", "two"], ["a", "b"], 3), all),
  ).toBe("ofs bench smoke --factory shop-1");
  expect(commandOf("shop-1", "smoke", plan(["one"], ["a", "b"], 2), all)).toBe(
    "ofs bench smoke --factory shop-1 --task one --trials 2",
  );
  expect(
    commandOf("shop-1", "smoke", plan(["one", "two"], ["it's b"], 3), all),
  ).toBe("ofs bench smoke --factory shop-1 --configuration 'it'\\''s b'");
});
