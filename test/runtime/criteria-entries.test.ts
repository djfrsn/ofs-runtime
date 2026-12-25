/**
 * A list of criteria sent as one entry (docs/review.md, "A list in one entry"): it becomes its
 * items when a task starts, and any other entry stays as it was sent. `start_task` itself is in
 * `test/mcp/criteria.test.ts`, a poll's item in `poll-triggers.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { criteriaOfEntries } from "../../src/exec/criteria.js";
import { checkedNewTask } from "../../src/runtime/new-task.js";
import { logOf } from "../review/helpers.js";
import { waiting } from "./rework-helpers.js";

/** The criteria of a new task that is given these entries. */
const listedCriteria = (criteria: string[]) =>
  checkedNewTask({ request: "a change", criteria }).criteria;

const texts = (entries: string[]) =>
  criteriaOfEntries(entries).criteria?.map((c) => c.text);

describe("the entries of a list of criteria", () => {
  it("become their items when they are a list, numbered or with marks, with ids over the whole list", () => {
    expect(
      listedCriteria([
        "Given a, then b.",
        "# Criteria\n1. Given c,\n   then d.\n2) Given e.",
        "- [ ] Given f:\n  - one\n  - two\n\n- Given g.",
      ]),
    ).toEqual([
      { id: "AC1", text: "Given a, then b." },
      { id: "AC2", text: "Given c,\n   then d." },
      { id: "AC3", text: "Given e." },
      { id: "AC4", text: "Given f:\n  - one\n  - two" },
      { id: "AC5", text: "Given g." },
    ]);
  });

  it("stay one, as they were sent, when they are no list of two or more", () => {
    const kept = [
      "Given a, then b.",
      "Given a.\n\nWhen b.\n\nThen c.",
      "# A heading\n\nGiven a.",
      "All of these hold:\n1. One.\n2. Two.",
      "All of these hold:\n- one\n- two",
      "- Only one item.",
      "1. Only one item.",
    ];
    expect(texts(kept)).toEqual(kept);
  });

  it("are held to the limits by what comes out of them", () => {
    const many = Array.from({ length: 51 }, (_, i) => `${i + 1}. C${i}`);
    expect(() => listedCriteria([many.join("\n")])).toThrow(
      "criteria: the list holds 51 criteria, and a task carries at most 50",
    );
    // Longer than one criterion may be, and none of its items is.
    const long = `1. ${"x".repeat(3000)}\n2. ${"y".repeat(3000)}`;
    expect(texts([long])).toHaveLength(2);
  });
});

describe("a list a stage proposes in one entry", () => {
  it("is recorded as its items", async () => {
    const w = await waiting({
      given: [],
      request: { criteria: "proposed" },
      stages: {
        criteria: {
          worker: "foreman",
          prompt: "Propose.",
          outputs: "The acceptance criteria.",
          "x-ofs": { proposeCriteria: { approval: "none" } },
          to: "implement",
        },
      },
      extra: [
        {
          kind: "stage",
          stage: "criteria",
          reply: {
            result: {
              status: "done",
              outputs: { criteria: ["1. Given a.\n2. Given b."] },
            },
          },
        },
      ],
    });
    const proposed = (await logOf(w.home, w.taskId)).find(
      (e) => e.type === "criteria.proposed",
    );
    expect(proposed?.payload["criteria"]).toEqual([
      { id: "AC1", text: "Given a." },
      { id: "AC2", text: "Given b." },
    ]);
  });
});
