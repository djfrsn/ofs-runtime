// @module-tag ordinary
/** Which stage of a task's path stands under which state of its factory. */
import { expect, test } from "vitest";
import { minutesAgo } from "../../data/made-up.ts";
import { type MadeUpState, madeUpStates } from "../../data/made-up-states.ts";
import { statesOf } from "../../data/task-states.ts";
import { pathOf, type TaskStep } from "./path.ts";
import { pathGroups } from "./path-states.ts";
import { type MapData, readTaskAnswer } from "./reads.ts";
import { answer, task, visit } from "./seed.ts";
import type { TaskDetailView } from "./seed-types.ts";

const TWO: readonly MadeUpState[] = [
  ["Tested", ["checks", "review"]],
  ["Merged", ["land"]],
];

const said = (steps: readonly TaskStep[]) =>
  steps
    .map(({ name, state, note }) =>
      state === "ahead" && note !== undefined
        ? `${name} ${state} (${note})`
        : `${name} ${state}`,
    )
    .join(", ");

/** Each row as `name stand`, with its steps as `name state`, and those after it. */
function rowsOf(
  other: Partial<TaskDetailView>,
  reads: {
    ahead?: readonly string[];
    small?: ReadonlyMap<number, number>;
    map?: MapData;
  } = {},
) {
  const read = readTaskAnswer(answer(task("t-x", other))).task;
  const states = statesOf(read);
  if (states === undefined) throw new Error("no states");
  const { small = new Map<number, number>(), ahead = [], map } = reads;
  const blueprint = map?.blueprint ?? null;
  const steps = pathOf(read, {
    blueprint,
    small,
    ahead: { steps: ahead.map((stage) => ({ stage })) },
  });
  return pathGroups(read, { blueprint, small, steps, states }).map((group) => ({
    row: `${group.name}: ${group.stand}${group.open ? ", unfolded" : ""}`,
    in: said(group.steps),
    ...(group.after.length > 0 && { after: said(group.after) }),
  }));
}

const at = (stage: string) => ({
  stage,
  position: { scopes: [], phase: "stage" as const, stage },
});

test("sent back, a stage of a state is ahead again and the work before it is an earlier stage", () => {
  expect(
    rowsOf(
      {
        ...at("implement"),
        states: madeUpStates("-- -", TWO),
        stageVisits: [
          visit("implement", 60, 50),
          visit("checks", 50, 40),
          visit("review", 40, 30),
          visit("implement", 30, undefined, { visit: 2 }),
        ],
      },
      // The server says of the review alone that it comes again.
      { ahead: ["review", "land"] },
    ),
  ).toEqual([
    { row: "1 stage before Tested: run, unfolded", in: "Implement run" },
    { row: "Tested: open", in: "Checks ahead, Review ahead" },
    { row: "Merged: open", in: "Land ahead" },
  ]);
});

test("a stage of no state after one of a state has a row of its own, after that state", () => {
  expect(
    rowsOf(
      {
        ...at("tidy"),
        states: madeUpStates("oo -", TWO),
        stageVisits: [
          visit("checks", 50, 40),
          visit("review", 40, 30),
          visit("tidy", 30, undefined),
        ],
      },
      { ahead: ["land"] },
    ),
  ).toEqual([
    { row: "Tested: done", in: "Checks done, Review done", after: "Tidy run" },
    { row: "Merged: open", in: "Land ahead" },
  ]);
});

test("a stage the route leaves out is not listed, and one that failed says so", () => {
  expect(
    rowsOf({
      ...at("review"),
      status: "failed",
      finishedAt: minutesAgo(1),
      states: madeUpStates("nf -", TWO),
      stageVisits: [visit("review", 40, 30)],
    }),
  ).toEqual([
    { row: "Tested: fail, unfolded", in: "Review fail" },
    { row: "Merged: open", in: "Land ahead" },
  ]);
});

test("a small step that has no row on the path has one under its state", () => {
  expect(
    rowsOf(
      {
        ...at("review"),
        states: madeUpStates("or -", TWO),
        stageVisits: [
          visit("implement", 60, 50),
          visit("checks", 50, 50),
          visit("review", 40, undefined),
        ],
      },
      { small: new Map([[2, 1]]) },
    )[1],
  ).toEqual({ row: "Tested: run, unfolded", in: "Checks done, Review run" });
});

/** A stage `checks` that holds two others. */
const one = { maxVisits: 1, maxAttempts: 1, gates: [] };
const INSIDE: MapData = {
  blueprint: {
    scopes: [
      { name: "root", stages: ["checks"], start: [{ to: "checks" }] },
      { name: "checks", stages: ["lint", "unit"], start: [{ to: "lint" }] },
    ],
    stages: [
      { ...one, name: "checks", kind: "scope" },
      { ...one, name: "lint", kind: "leaf" },
      { ...one, name: "unit", kind: "leaf" },
    ],
  },
};

test("the stages inside a stage that is a part stand under its state", () => {
  expect(
    rowsOf(
      {
        stage: "unit",
        position: { scopes: ["checks"], phase: "stage", stage: "unit" },
        states: madeUpStates("r- -", TWO),
        stageVisits: [
          visit("checks", 50, undefined),
          visit("lint", 50, 40),
          visit("unit", 40, undefined),
        ],
      },
      { map: INSIDE },
    )[0],
  ).toEqual({
    row: "Tested: run, unfolded",
    in: "Lint done, Unit run, Review ahead",
  });
});

test("a stage that passed inside a part that failed is not marked as failed", () => {
  const inUnit = {
    status: "failed" as const,
    finishedAt: minutesAgo(1),
    stage: "unit",
    position: { scopes: ["checks"], phase: "stage" as const, stage: "unit" },
    states: madeUpStates("f- -", TWO),
    stageVisits: [
      visit("checks", 50, 1),
      visit("lint", 50, 40),
      visit("unit", 40, 1),
    ],
  };
  expect(rowsOf(inUnit, { map: INSIDE })[0]).toEqual({
    row: "Tested: fail, unfolded",
    in: "Lint done, Unit fail, Review ahead",
  });
});

test("a part left by a way out that does not count says so itself, and the stages inside it passed", () => {
  expect(
    rowsOf(
      {
        ...at("tidy"),
        states: madeUpStates("f- -", TWO),
        stageVisits: [
          visit("checks", 50, 30),
          visit("lint", 50, 40),
          visit("unit", 40, 30),
          visit("tidy", 30, undefined),
        ],
      },
      { map: INSIDE },
    )[0],
  ).toEqual({
    row: "Tested: fail, unfolded",
    in: "Lint done, Unit done, Checks fail, Review ahead",
    after: "Tidy run",
  });
});

test("a stage that failed and is ahead again, while the task mends it, has one row", () => {
  expect(
    rowsOf(
      {
        ...at("fix"),
        states: madeUpStates("of -", TWO),
        stageVisits: [
          visit("checks", 50, 40),
          visit("review", 40, 30),
          visit("fix", 30, undefined),
        ],
      },
      { ahead: ["review", "land"] },
    )[0],
  ).toEqual({
    row: "Tested: fail",
    in: "Checks done, Review ahead (failed)",
    after: "Fix run",
  });
});
