// @module-tag ordinary
/** Which tasks that are under way the list has under Waiting, and which under Running, and what it knows of their moment. */
import { expect, test } from "vitest";
import { madeUpCost, madeUpId } from "../../data/made-up.ts";
import { NO_FILTERS } from "./filters.ts";
import { listOf, rowsFor, tabOf } from "./model.ts";
import type { TaskData } from "./reads.ts";

const since = "2026-01-15T10:00:00.000Z";
const task = (other: Partial<TaskData>): TaskData => ({
  factory: { id: madeUpId("storefront", 0), name: "storefront" },
  id: "t-1",
  title: "Made up",
  status: "running",
  createdAt: since,
  cost: madeUpCost(1),
  rework: 0,
  ...other,
});

/** The rest of an answer of the list, which says nothing of these tasks. */
const REST = {
  factories: [],
  stages: [],
  runtimeAlive: true,
  definitions: { rework: "" },
};

test("AC5: one that waits to run a step again is under Waiting by what it does, not under Running", () => {
  expect(tabOf(task({ status: "waiting_retry" }))).toBe("waiting");
  // A run that only looks whether it may go on has the status of one that runs.
  for (const kind of ["land-wait", "pull-checks"] as const)
    expect(tabOf(task({ doing: { kind, since } }))).toBe("waiting");
  expect(tabOf(task({ doing: { kind: "command", since, note: "x" } }))).toBe(
    "waiting",
  );
  expect(tabOf(task({ doing: { kind: "command", since } }))).toBe("running");
});

test("one that waits for a merge is under Waiting on you, whatever its status", () => {
  for (const status of ["running", "waiting_retry"])
    expect(tabOf(task({ status, doing: { kind: "merge", since } }))).toBe(
      "waiting_gate",
    );
});

test("a task that waits for the machine holds its slot: it stays under Running and says what it waits for", () => {
  const [one] = listOf({
    now: since,
    tasks: [task({ doing: { kind: "machine", since, next: "browser" } })],
    ...REST,
  });
  expect(one?.tab).toBe("running");
  expect(one?.row).toMatchObject({
    mark: "running",
    state: "Waiting for local machine",
    pill: { word: "Waiting for local machine", detail: "Next: browser" },
  });
});

test("the search finds a task by the model that has the turn, by its id and by its name (AC2)", () => {
  const model = "claude-opus-5-6";
  const on = listOf({
    now: since,
    tasks: [
      task({ id: "t-1", doing: { kind: "agent", since, model } }),
      task({ id: "t-2", doing: { kind: "agent", since } }),
    ],
    ...REST,
  });
  for (const q of [model, "Opus 5.6"])
    expect(
      rowsFor(on, { ...NO_FILTERS, q }).map(({ id }) => id),
      q,
    ).toEqual(["t-1"]);
});

test("one at a usage limit says when it goes on, and whose limit it is as the title", () => {
  const limit = {
    kind: "limit",
    since,
    adapter: "claude-code",
    what: "weekly limit",
    resetsAt: "2026-01-15T14:30:00.000Z",
  } as const;
  const [one] = listOf({
    now: since,
    tasks: [task({ status: "waiting_retry", doing: limit })],
    ...REST,
  });
  expect(one?.row.pill).toMatchObject({
    word: "Waiting for usage limit",
    when: expect.stringMatching(/^Resumes \d\d:\d\d$/),
    detail: "Claude Code · weekly limit",
  });
});

test("without a runner a row that waits names no time, since nothing is tried until one is on", () => {
  const later = "2026-01-15T10:03:00.000Z";
  const whenOf = (now: string, doing?: TaskData["doing"]) =>
    listOf({
      now,
      tasks: [task({ status: "waiting_retry", retryDueAt: later, doing })],
      ...REST,
    })[0]?.row.pill?.when;
  expect(whenOf(since)).toMatch(/^Tries again /);
  expect(whenOf(since, { kind: "offline" })).toBeUndefined();
  // Nor does any row name a time that has passed.
  expect(whenOf(later)).toBeUndefined();
});
