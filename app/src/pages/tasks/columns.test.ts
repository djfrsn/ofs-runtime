/** The rules of the board, each alone: where a task stands, which columns there are, in which order. */
import { expect, test } from "vitest";
import {
  cardsFor,
  columnsOf,
  inPlace,
  listsFinished,
  MOST_FINISHED,
  saysNone,
  showsFinished,
} from "./columns.ts";
import { type Filters, NO_FILTERS } from "./filters.ts";
import { listOf } from "./model.ts";
import { readTasks, tasksPath } from "./reads.ts";
import { EACH, FACTORY, ONE_OF_EACH, task } from "./seed.ts";

const DATA = readTasks(ONE_OF_EACH.get(tasksPath(FACTORY.id)));

const leaf = (name: string) => ({ name, kind: "leaf" }) as const;
const STAGES = [
  leaf("spec"),
  { name: "work", kind: "scope" } as const,
  leaf("implement"),
  leaf("deliver"),
  leaf("scoping"),
];
const LIST = { kind: "inside", path: "/f/tasks?view=list" } as const;

type Tasks = Parameters<typeof listOf>[0]["tasks"];

const cardsOf = (
  tasks: Tasks,
  { finished = false, ...filters }: Partial<Filters> & { finished?: boolean },
) =>
  cardsFor(listOf({ ...DATA, tasks }), { ...NO_FILTERS, ...filters }, finished);

function board(
  tasks: Tasks,
  asked: Partial<Filters> & { finished?: boolean } = {},
) {
  const { finished = false } = asked;
  return columnsOf(cardsOf(tasks, asked), {
    stages: STAGES,
    finished,
    list: LIST,
    listsFinished: listsFinished({ tab: asked.tab ?? "all" }),
  });
}
const read = (one: ReturnType<typeof task>): Tasks =>
  readTasks({ ...DATA, tasks: [one] }).tasks;
const said = (columns: ReturnType<typeof board>) =>
  columns.map(({ name, cards }) => [name, cards.map(({ text }) => text)]);

test("first those not started, then the stages where work happens in the blueprint's order, then those it lost", () => {
  expect(said(board(DATA.tasks))).toEqual([
    ["Not started", ["stock-alerts"]],
    ["Spec", ["gift-message"]],
    ["Implement", ["search-index", "order-export"]],
    ["Deliver", []],
    ["Scoping", ["checkout-limits"]],
    ["Wait for ci", ["price-rounding"]],
    ["Wait for review", ["address-book"]],
  ]);
});

test("a stage has a name for people and its identifier as its title, and a scope a column only while a task stands at it", () => {
  const names = board(read(task("in", 5, { stage: "work" }))).map(
    ({ name, detail }) => [name, detail],
  );
  expect(names[2]).toEqual(["Work", "work"]);
  expect(board(DATA.tasks).map(({ name }) => name)).not.toContain("Work");
});

test("a column says that a task in it waits for an answer or for a slot, and nothing else", () => {
  const notes = board(DATA.tasks).flatMap(({ name, note }) =>
    note === undefined ? [] : [[name, note]],
  );
  expect(notes).toEqual([
    ["Not started", "Waiting for a runner slot"],
    ["Scoping", "Waiting on you"],
  ]);
});

test("a queued task that was at a stage stands there; a stage named like a column of the board is its own", () => {
  const queued = read(
    task("back", 5, { status: "queued", stage: "implement", name: "back" }),
  );
  expect(said(board(queued))[2]).toEqual(["Implement", ["back"]]);
  const named = read(task("odd", 5, { stage: "finished", name: "odd" }));
  expect(said(board(named, { finished: true })).slice(-2)).toEqual([
    ["Finished", ["odd"]],
    ["Finished", []],
  ]);
});

test("the finished are on the board only when they are asked for", () => {
  expect(showsFinished(NO_FILTERS, false)).toBe(false);
  expect(showsFinished(NO_FILTERS, true)).toBe(true);
  for (const tab of ["completed", "failed", "cancelled"] as const)
    expect(showsFinished({ ...NO_FILTERS, tab }, false)).toBe(true);
  expect(showsFinished({ ...NO_FILTERS, tab: "held" }, false)).toBe(false);
  expect(showsFinished({ ...NO_FILTERS, ids: ["t-1"] }, false)).toBe(true);
  const last = board(DATA.tasks, { finished: true }).at(-1);
  expect(last?.name).toBe("Finished");
  expect(last?.cards.map(({ text }) => text)).toEqual([
    "invoice-footer",
    "image-resize",
    "coupon-codes",
    "wishlist",
  ]);
  expect(last?.more).toBeUndefined();
});

test("of many finished tasks the first are cards, and a link leads to all", () => {
  const many = readTasks({
    ...DATA,
    tasks: Array.from({ length: 1200 }, (_, at) =>
      task(`${at}`, at, { status: "completed" }),
    ),
  }).tasks;
  const last = board(many, { tab: "completed", finished: true }).at(-1);
  expect(last?.cards).toHaveLength(MOST_FINISHED);
  expect(last?.more).toEqual({
    count: 1200,
    text: "All 1,200 in the list",
    to: LIST,
  });
  // The list of all tasks has the unfinished ones too.
  expect(board(many, { finished: true }).at(-1)?.more?.text).toBe(
    "More in the list",
  );
});

test("the filters and the order of the list hold for the cards", () => {
  expect(
    said(board(DATA.tasks, { stage: "implement", sort: "cost" }))[2],
  ).toEqual(["Implement", ["order-export", "search-index"]]);
  expect(cardsOf(DATA.tasks, { tab: "waiting_gate" })).toHaveLength(1);
});

test("a held card says what is so now, in the column where it stood", () => {
  const [was] = cardsOf(DATA.tasks, { tab: "waiting_gate" });
  const [now] = cardsOf(
    read({ ...(EACH[0] ?? task("gate", 1)), status: "running", stage: "spec" }),
    {},
  );
  if (!was || !now) throw new Error("both are cards");
  const kept = inPlace(now, was);
  expect([kept.column, kept.note, kept.state]).toEqual([
    "stage scoping",
    "Waiting on you",
    "Running",
  ]);
  expect(inPlace(now, now)).toBe(now);
});

test("a board with no card is drawn as it is, but a tab or a filter with none says so", () => {
  expect(saysNone([], NO_FILTERS)).toBe(false);
  expect(saysNone([], { ...NO_FILTERS, tab: "held" })).toBe(true);
  expect(saysNone([], { ...NO_FILTERS, q: "x" })).toBe(true);
  const cards = cardsOf(DATA.tasks, { tab: "held" });
  expect(saysNone(cards, { ...NO_FILTERS, tab: "held" })).toBe(false);
});
