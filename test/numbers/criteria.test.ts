/**
 * The numbers of acceptance criteria (docs/ui.md, "Numbers"): how many a task is given and has
 * in force, how many answers at a gate changed them, and how many single criteria those answers
 * added, removed and changed, read from `task.created` and `gate.answered`.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CRITERIA_DEFINITIONS,
  numbersReport,
  taskNumbers,
  type NumbersEvent,
} from "../../src/numbers/index.js";

const c = (id: string) => ({ id, text: `Criterion ${id}.` });

function events(taskId: string, rest: NumbersEvent[]): NumbersEvent[] {
  return [
    ...rest,
    {
      type: "step.committed",
      time: "2026-03-01T12:00:00Z",
      taskId,
      payload: { status: "completed" },
    },
  ];
}

const created = (taskId: string, criteria?: unknown[]): NumbersEvent => ({
  type: "task.created",
  time: "2026-03-01T10:00:00Z",
  taskId,
  payload: criteria === undefined ? {} : { criteria },
});

/** What the answers of these cases carry of a `gate.answered` payload. */
interface Answer {
  choice?: string;
  criteria?: unknown[];
  criteriaOps?: unknown[];
}

const answered = (taskId: string, payload: Answer): NumbersEvent => ({
  type: "gate.answered",
  time: "2026-03-01T11:00:00Z",
  taskId,
  payload: { gateId: "g-1", by: "human", ...payload },
});

/** Given two; one answer removes one, changes one and adds two; a second answer changes nothing. */
const edited = taskNumbers(
  "t-edited",
  events("t-edited", [
    created("t-edited", [c("AC1"), c("AC2")]),
    answered("t-edited", {
      criteria: [c("AC2"), c("AC3"), c("AC4")],
      criteriaOps: [
        { op: "remove", id: "AC1" },
        { op: "change", id: "AC2", text: "New." },
        { op: "add", id: "AC3", text: "x" },
        { op: "add", id: "AC4", text: "y" },
      ],
    }),
    answered("t-edited", { choice: "ship" }),
  ]),
);

/** A log written before `criteriaOps` existed: the answer replaced the whole list. */
const old = taskNumbers(
  "t-old",
  events("t-old", [
    created("t-old", [c("AC1"), c("AC2"), c("AC3")]),
    answered("t-old", { criteria: [c("AC1")] }),
  ]),
);

const none = taskNumbers("t-none", events("t-none", [created("t-none")]));

describe("criteria numbers of one task", () => {
  it("counts what the request gave, what is in force, and what each answer's ops did", () => {
    expect(edited.criteria).toEqual({
      given: 2,
      inForce: 3,
      changingAnswers: 1,
      added: 2,
      removed: 1,
      changed: 1,
    });
  });

  it("reads an answer without ops as a whole replacement", () => {
    expect(old.criteria).toEqual({
      given: 3,
      inForce: 1,
      changingAnswers: 1,
      added: 1,
      removed: 3,
      changed: 0,
    });
  });

  it("a task without criteria counts none", () => {
    expect(none.criteria).toEqual({
      given: 0,
      inForce: 0,
      changingAnswers: 0,
      added: 0,
      removed: 0,
      changed: 0,
    });
  });
});

describe("criteria numbers of the report", () => {
  const { criteria } = numbersReport([edited, old, none], {}).total;

  it("sums each count, names the tasks behind it, and takes the mean over every task", () => {
    expect(criteria.given).toEqual({
      count: { value: 5, tasks: ["t-edited", "t-old"] },
      mean: 5 / 3,
    });
    expect(criteria.inForce.count.value).toBe(4);
    expect(criteria.changingAnswers).toEqual({
      count: { value: 2, tasks: ["t-edited", "t-old"] },
      mean: 2 / 3,
    });
    expect(criteria.added.count.value).toBe(3);
    expect(criteria.removed.count.value).toBe(4);
    expect(criteria.changed.count).toEqual({ value: 1, tasks: ["t-edited"] });
  });

  it("no task: every count is 0 and no mean is given", () => {
    const empty = numbersReport([], {}).total.criteria;
    expect(empty.given).toEqual({ count: { value: 0, tasks: [] }, mean: null });
  });

  it("docs/ui.md holds each definition as the code words it", () => {
    const doc = readFileSync(
      new URL("../../docs/ui.md", import.meta.url),
      "utf8",
    );
    for (const [key, definition] of Object.entries(CRITERIA_DEFINITIONS))
      expect(doc, key).toContain(definition);
  });
});
