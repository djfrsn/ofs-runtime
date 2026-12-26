/** The rules of the list, each alone: the tab of a task, what its row says, what the filters leave. */
import { expect, test } from "vitest";
import { clock } from "../../data/clock-words.ts";
import { PAUSED } from "../../data/doing.ts";
import { madeUpCost, madeUpId } from "../../data/made-up.ts";
import { startKey } from "../../data/start.ts";
import { type Filters, NO_FILTERS } from "./filters.ts";
import {
  automationsOf,
  costOf,
  countsOf,
  finishersOf,
  listOf,
  rowsFor,
  tabOf,
} from "./model.ts";
import { readTasks, type TaskData, tasksPath } from "./reads.ts";
import { FIELDS_ABSENT, ONE_OF_EACH, RUNNER_STOPPED } from "./seed.ts";

const FACTORY = madeUpId("storefront", 0);

const dataOf = (answers: ReadonlyMap<string, unknown>) =>
  readTasks(answers.get(tasksPath(FACTORY)));

const EACH = dataOf(ONE_OF_EACH);
const list = listOf(EACH);
const rowOf = (id: string, from = list) => {
  const found = from.find(({ task }) => task.id === id);
  if (found === undefined) throw new Error(`no task ${id}`);
  return found.row;
};
const rowTask = (id: string) => {
  const found = list.find(({ task }) => task.id === id);
  if (found === undefined) throw new Error(`no task ${id}`);
  return found.task;
};
const AGAIN = `Tries again ${clock(rowTask("t-retry").retryDueAt ?? "", EACH.now)}`;
const shown = (filters: Partial<Filters>) =>
  rowsFor(list, { ...NO_FILTERS, ...filters }).map(({ text }) => text);

const task = (other: Partial<TaskData>): TaskData => ({
  factory: { id: FACTORY, name: "storefront" },
  id: "t-1",
  title: "Made up",
  status: "running",
  createdAt: "2026-01-15T10:00:00.000Z",
  cost: madeUpCost(1),
  rework: 0,
  ...other,
});
const HOLD = { kind: "no-agent", message: "no agent" };

test("AC5: a task is under the tab of its state, and one that waits to run again under Waiting", () => {
  expect(tabOf(task({ status: "waiting_gate" }))).toBe("waiting_gate");
  expect(tabOf(task({ status: "running" }))).toBe("running");
  expect(tabOf(task({ status: "waiting_retry" }))).toBe("waiting");
  expect(tabOf(task({ status: "queued" }))).toBe("queued");
  expect(tabOf(task({ status: "completed" }))).toBe("completed");
  expect(tabOf(task({ status: "failed" }))).toBe("failed");
  expect(tabOf(task({ status: "cancelled" }))).toBe("cancelled");
});

test("a held task is under Held whatever else it is, until it has ended", () => {
  expect(tabOf(task({ status: "waiting_gate", holds: [HOLD] }))).toBe("held");
  expect(tabOf(task({ status: "queued", holds: [HOLD] }))).toBe("held");
  expect(tabOf(task({ status: "failed", holds: [HOLD] }))).toBe("failed");
  expect(tabOf(task({ holds: [] }))).toBe("running");
});

test("a task whose worker asked for its gate is blocked while the gate is open, unless it is held", () => {
  const blocked = { blocked: true } as const;
  expect(tabOf(task({ status: "waiting_gate", ...blocked }))).toBe("blocked");
  expect(
    tabOf(task({ status: "waiting_gate", ...blocked, holds: [HOLD] })),
  ).toBe("held");
  expect(tabOf(task({ status: "running", ...blocked }))).toBe("running");
  expect(tabOf(task({ status: "cancelled", ...blocked }))).toBe("cancelled");
});

test("a status the page does not know is under no tab, and its row says the status", () => {
  const data = { ...EACH, tasks: [task({ status: "paused", stage: "spec" })] };
  const [one] = listOf(data);
  expect(one?.tab).toBeUndefined();
  expect(one?.row).toMatchObject({
    mark: "ended",
    state: "paused",
    pill: { word: "paused", detail: "Unknown state" },
    place: { text: "Spec", detail: "spec" },
  });
  expect(rowsFor([...list, ...(one ? [one] : [])], NO_FILTERS)).toHaveLength(
    list.length + 1,
  );
});

test("every task is counted under one tab, so the counts add up to the list", () => {
  const counts = countsOf(list);
  expect(counts).toEqual({
    waiting_gate: 1,
    running: 3,
    waiting: 1,
    queued: 1,
    held: 1,
    completed: 2,
    failed: 1,
    blocked: 0,
    cancelled: 1,
  });
  expect(Object.values(counts).reduce((sum, one) => sum + one, 0)).toBe(
    list.length,
  );
});

test("a cost is a lower bound, an estimate or a dash, and never $0.00", () => {
  expect(costOf(madeUpCost(0.71))).toEqual({
    text: "$0.71",
    detail: "As the agents reported it",
  });
  expect(costOf(madeUpCost(0.38, { notReported: 2 }))).toEqual({
    text: "≥ $0.38",
    detail: "2 turns reported no cost, so the real cost may be higher",
  });
  expect(costOf(madeUpCost(0.38, { notReported: 1 })).detail).toBe(
    "1 turn reported no cost, so the real cost may be higher",
  );
  expect(
    costOf({
      usd: null,
      estimatedUsd: 1.5,
      reported: 0,
      estimated: 2,
      notReported: 0,
    }),
  ).toEqual({
    text: "~ $1.50",
    detail: "Estimated by the runtime: no turn reported a cost",
  });
  expect(costOf(madeUpCost(null, { notReported: 3 }))).toEqual({
    text: "—",
    detail: "Not reported: 3 turns reported no cost",
  });
  expect(
    costOf({
      usd: null,
      estimatedUsd: null,
      reported: 0,
      estimated: 0,
      notReported: 0,
    }),
  ).toEqual({ text: "—", detail: "No agent has taken a turn" });
  // Nothing is told of a turn until it ends, however long the first one takes.
  expect(costOf(madeUpCost(null), true)).toEqual({
    text: "—",
    detail: "Told when the first turn ends",
  });
});

test("a row is named by the task's name, links to the task and says how it was started", () => {
  expect(rowOf("t-gate")).toMatchObject({
    id: "t-gate",
    to: { kind: "inside", path: `/${FACTORY}/tasks/t-gate` },
    text: "checkout-limits",
    ticket: "X-checkout",
    mark: "waiting",
    state: "Waiting on you",
    pill: { state: "warn", word: "Waiting on you" },
    place: { text: "Scoping", detail: "scoping" },
    start: {
      kind: "person",
      name: "sam",
      detail: "Started by sam · Control room",
    },
    cost: "≥ $0.38",
  });
  expect(rowOf("t-run").start).toEqual({
    kind: "automation",
    name: "issues",
    more: "#412",
    detail: "Started by issues · Poll",
  });
  expect(rowOf("t-run").pill).toBeUndefined();
  expect(rowOf("t-review").back).toBe(2);
  expect(rowOf("t-run").back).toBeUndefined();
});

test("a row without a title has the first line of the request in its place, then the id, and its ticket beside either", () => {
  const names = (other: Partial<TaskData>) =>
    listOf({ ...EACH, tasks: [task(other)] })[0]?.row;
  const called = (other: Partial<TaskData>) => {
    const { text, ticket, standIn } = names(other) ?? {};
    return [text, ticket, standIn];
  };
  expect(called({ ticket: "X-key" })).toEqual(["Made up", "X-key", true]);
  expect(called({ ticket: "X-key", name: "one" })).toEqual([
    "one",
    "X-key",
    undefined,
  ]);
  expect(called({ name: "made up", standIn: true })).toEqual([
    "made up",
    undefined,
    true,
  ]);
  // A task named after its ticket says it once.
  expect(called({ ticket: "X-key", name: "X-key" })[1]).toBeUndefined();
  expect(called({})).toEqual(["Made up", undefined, true]);
  expect(called({ title: "" })).toEqual(["t-1", undefined, undefined]);
});

test("each state has its mark and its words", () => {
  expect(rowOf("t-held")).toMatchObject({
    mark: "held",
    pill: {
      state: "held",
      word: "Held",
      detail: "No agent is named that may do its next turn",
    },
    place: { text: "Spec", detail: "spec" },
  });
  expect(rowOf("t-retry")).toMatchObject({
    mark: "queued",
    state: "Waiting",
    pill: { state: "none", word: "Waiting for next attempt" },
    place: { text: "Wait for ci", detail: "wait-for-ci" },
  });
  expect(rowOf("t-retry").pill?.detail).toBe(
    "landing: 2 checks of the pull request are not done",
  );
  expect(rowOf("t-retry").pill?.when).toBe(AGAIN);
  expect(rowOf("t-queued")).toMatchObject({
    mark: "queued",
    pill: { word: "Queued", detail: "Waiting for a runner slot" },
    cost: "—",
  });
  expect(rowOf("t-queued").place).toBeUndefined();
  expect(rowOf("t-done")).toMatchObject({ mark: "done", state: "Completed" });
  expect(rowOf("t-done").pill).toBeUndefined();
  expect(rowOf("t-failed")).toMatchObject({
    mark: "failed",
    pill: {
      state: "fail",
      word: "Failed at Security check",
      detail: "the check unit-tests failed 3 times",
    },
  });
  expect(rowOf("t-cancelled")).toMatchObject({
    mark: "ended",
    pill: { word: "Cancelled" },
  });
});

test("a hold that is not about the factory's files says what the server says", () => {
  const held = task({ holds: [HOLD, { kind: "other", message: "wait" }] });
  const [one] = listOf({ ...EACH, tasks: [held] });
  expect(one?.row.pill?.detail).toBe("no agent · wait");
});

test("a task a person landed is complete, and says it was finished by hand, with the commit", () => {
  expect(rowOf("t-resolved")).toMatchObject({
    mark: "hand",
    state: "Finished by hand",
    stepIns: 3,
    pill: {
      state: "hand",
      word: "Finished by hand",
      code: "4f1c2d9",
      detail:
        "Failed at Implement · Finished by release-desk: finished the last check by hand",
    },
  });
  expect(rowOf("t-resolved").place).toBeUndefined();
  const merged = task({ status: "completed", finishedByHand: {} });
  const cancelled = task({
    status: "cancelled",
    resolved: { note: "by hand", by: "delegate", delegate: "bot", for: "sam" },
    finishedByHand: {},
  });
  const both = listOf({ ...EACH, tasks: [merged, cancelled] });
  expect(both.map(({ tab, row }) => [tab, row.pill?.detail])).toEqual([
    ["completed", "Landed by a person"],
    ["completed", "Cancelled · Finished by bot for sam: by hand"],
  ]);
  expect(finishersOf(both)).toEqual({ all: 2, factory: 0, hand: 2 });
});

test("a task the runner found landed keeps its mark and says Resolved, with the commit", () => {
  const resolved = {
    note: "it is on main",
    by: "runtime",
    commit: "4f1c2d9a8b7",
  };
  const failed = task({ status: "failed", stage: "implement", resolved });
  const [found] = listOf({ ...EACH, tasks: [failed] });
  expect(found?.tab).toBe("failed");
  expect(found?.row).toMatchObject({
    mark: "failed",
    state: "Failed, resolved",
    pill: {
      state: "ok",
      word: "Resolved",
      detail: "Failed at Implement · Resolved by the factory: it is on main",
    },
    place: { text: "4f1c2d9" },
  });
  const { commit: _commit, ...unnamed } = resolved;
  const cancelled = task({ status: "cancelled", resolved: unnamed });
  const [one] = listOf({ ...EACH, tasks: [cancelled] });
  expect(one?.row).toMatchObject({
    mark: "ended",
    state: "Cancelled, resolved",
    pill: { detail: "Cancelled · Resolved by the factory: it is on main" },
  });
  expect(one?.row.place).toBeUndefined();
});

test("a failed task with no stage and no reason says so", () => {
  const [one] = listOf({ ...EACH, tasks: [task({ status: "failed" })] });
  expect(one?.row.pill).toEqual({
    state: "fail",
    word: "Failed",
    detail: "no reason is recorded",
  });
});

test("a task that was running when the runner stopped is paused, and its mark is not of one that runs", () => {
  expect(rowOf("t-run", listOf(dataOf(RUNNER_STOPPED)))).toMatchObject({
    mark: "paused",
    state: "Paused",
    pill: PAUSED,
  });
  const waits = task({ status: "waiting_retry" });
  const [one] = listOf({ ...EACH, tasks: [waits] });
  expect(one?.row.pill?.detail).toBe("Not using a runner slot");
  const waiting = "claude-code has reached its weekly limit until Thu, 11:00";
  const [limited] = listOf({ ...EACH, tasks: [{ ...waits, waiting }] });
  expect(limited?.row.pill?.detail).toBe(waiting);
});

test("a server that says less leaves the row's places empty", () => {
  const bare = listOf(dataOf(FIELDS_ABSENT));
  const row = rowOf("t-gate", bare);
  expect(row.start).toBeUndefined();
  expect(row.place).toBeUndefined();
  expect(row.text).toBe("Limit the items of one checkout");
  expect(startKey(task({}).startedBy)).toBe("");
});

test("the tab, the stage, the trigger, the text and the chosen ids each narrow the list", () => {
  expect(shown({})).toHaveLength(11);
  expect(shown({ tab: "running" })).toEqual([
    "search-index",
    "order-export",
    "address-book",
  ]);
  expect(shown({ tab: "waiting" })).toEqual(["price-rounding"]);
  expect(shown({ tab: "held" })).toEqual(["gift-message"]);
  expect(shown({ stage: "implement" })).toEqual([
    "search-index",
    "order-export",
    "coupon-codes",
  ]);
  expect(shown({ trigger: "by:issues" })).toEqual([
    "search-index",
    "price-rounding",
    "order-export",
    "address-book",
  ]);
  expect(shown({ trigger: "manual", tab: "failed" })).toEqual(["image-resize"]);
  expect(shown({ tab: "completed", by: "hand" })).toEqual(["coupon-codes"]);
  expect(shown({ tab: "completed", by: "factory" })).toEqual([
    "invoice-footer",
  ]);
  expect(shown({ ids: ["t-failed", "t-none"] })).toEqual(["image-resize"]);
  expect(automationsOf(list)).toEqual(["issues"]);
});

test("the search looks through the name, the key, the request, the id, the stage and the state", () => {
  expect(shown({ q: "  CHECKOUT-lim " })).toEqual(["checkout-limits"]);
  expect(shown({ q: "x-checkout" })).toEqual(["checkout-limits"]);
  expect(shown({ q: "gift message" })).toEqual(["gift-message"]);
  expect(shown({ q: "t-queued" })).toEqual(["stock-alerts"]);
  expect(shown({ q: "wait-for-ci" })).toEqual(["price-rounding"]);
  expect(shown({ q: "resolved" })).toEqual(["coupon-codes"]);
  expect(shown({ q: "no-such-task" })).toEqual([]);
});

test("the search finds a task by words of its name in any order, and by its state with its stage", () => {
  const named = listOf({
    ...EACH,
    tasks: [
      task({ id: "t-wj6k2p", name: "X-stuck-review" }),
      task({ id: "t-5hq8rd", name: "X-fast-pages" }),
      task({ id: "t-f1", name: "one", status: "failed", stage: "deliver" }),
      task({ id: "t-f2", name: "two", status: "failed", stage: "review" }),
      task({
        id: "t-f3",
        name: "three",
        status: "completed",
        stage: "deliver",
      }),
      task({ id: "t-g1", name: "four", status: "waiting_gate" }),
    ],
  });
  const names = (q: string) =>
    rowsFor(named, { ...NO_FILTERS, q }).map(({ text }) => text);
  for (const q of ["stuck review", "review stuck", "stuck-review", "t-wj6"])
    expect(names(q), q).toEqual(["X-stuck-review"]);
  expect(names("failed deliver")).toEqual(["one"]);
  expect(names("waiting on you")).toEqual(["four"]);
});

test("the search finds a task by its title and by its ticket", () => {
  const titled = listOf({
    ...EACH,
    tasks: [
      task({ id: "t-1", name: "Round prices the same way", ticket: "SHOP-7" }),
      task({ id: "t-2", name: "Add a gift message", ticket: "SHOP-8" }),
    ],
  });
  const ids = (q: string) =>
    rowsFor(titled, { ...NO_FILTERS, q }).map(({ id }) => id);
  expect(ids("round prices")).toEqual(["t-1"]);
  expect(ids("shop-8")).toEqual(["t-2"]);
  expect(ids("SHOP").toSorted()).toEqual(["t-1", "t-2"]);
});

test("the list is ordered by when a task started, when it finished, or what it cost", () => {
  expect(shown({ sort: "newest" }).slice(0, 2)).toEqual([
    "stock-alerts",
    "checkout-limits",
  ]);
  expect(shown({ sort: "oldest" }).slice(0, 2)).toEqual([
    "wishlist",
    "coupon-codes",
  ]);
  // Those that finished, last first; then those that have not, newest first.
  expect(shown({ sort: "finished" }).slice(0, 5)).toEqual([
    "invoice-footer",
    "image-resize",
    "coupon-codes",
    "wishlist",
    "stock-alerts",
  ]);
  // A cost nobody reported is under every cost that is known.
  expect(shown({ sort: "cost" })).toEqual([
    "address-book",
    "coupon-codes",
    "invoice-footer",
    "image-resize",
    "order-export",
    "price-rounding",
    "search-index",
    "wishlist",
    "checkout-limits",
    "gift-message",
    "stock-alerts",
  ]);
});

test("the slowest are first by the time from their creation to their end, and those that have not ended last", () => {
  const took = (id: string, from: string, to: string) =>
    task({
      id,
      name: id,
      status: "completed",
      createdAt: `2026-01-15T${from}:00.000Z`,
      finishedAt: `2026-01-15T${to}:00.000Z`,
    });
  const open = task({
    id: "open",
    name: "open",
    createdAt: "2026-01-14T00:00:00.000Z",
  });
  const all = listOf({
    ...EACH,
    tasks: [
      took("quick", "09:00", "10:00"),
      open,
      took("slow", "01:00", "08:00"),
    ],
  });
  expect(
    rowsFor(all, { ...NO_FILTERS, sort: "slowest" }).map(({ text }) => text),
  ).toEqual(["slow", "quick", "open"]);
});

test("by stage, the tasks of one stage stand together, newest first, and those at none come last", () => {
  const sorted = rowsFor(list, { ...NO_FILTERS, sort: "stage" }).map(
    ({ id }) => EACH.tasks.find((one) => one.id === id)?.stage,
  );
  const named = sorted.filter((stage) => stage !== undefined);
  expect(named).toEqual(named.toSorted((a, b) => a.localeCompare(b)));
  expect(sorted.slice(named.length).every((one) => one === undefined)).toBe(
    true,
  );
  expect(shown({ sort: "stage", stage: "implement" })).toEqual([
    "search-index",
    "order-export",
    "coupon-codes",
  ]);
});
