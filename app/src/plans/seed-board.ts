/** The made-up queue of the workbench and the tests, as the runtime keeps one, in the frame's first factory. */
import type { PlanTaskView } from "../../../src/ui/server/plans/types.ts";
import { madeUpId, minutesAgo } from "../data/made-up.ts";
import type { PageState } from "../pages/bench.ts";
import { MAY_START } from "../pages/new-task/seed.ts";
import {
  deletedPath,
  type QueueData,
  type QueuedTask,
  queuePath,
  type StepData,
  stepsPath,
} from "./queue-reads.ts";
import { BARE, joined, TAKES, taskOf } from "./seed-drafts.ts";
import { groupOf, LONG_WORDS, named, planOf, plansAnswer } from "./seed.ts";

const NAME = "storefront";
const FACTORY = madeUpId(NAME, 0);
const LONG = "a-name-that-does-not-fit-on-one-line-of-any-window-there-is";

type More = Partial<QueuedTask>;

/** A queued task by the number its key ends with. */
const one = (key: string, title: string, feature: string, more: More = {}) =>
  taskOf({
    key: `Q-${key}`,
    title,
    feature,
    state: "queued",
    ...more,
    after: (more.after ?? []).map((other) => `Q-${other}`),
  });
const started = (key: string, title: string, feature: string) =>
  one(key, title, feature, { state: "started", taskId: `t-${key}` });

const TASKS: readonly QueuedTask[] = [
  started("pay", "Pay with a saved card", "Checkout"),
  started("tax", "Show the tax of each line", "Checkout"),
  started("ship", "Choose a day for the parcel", "Checkout"),
  started("gift", "Wrap a parcel as a gift", "Checkout"),
  started("zip", "Fill in the town from the code", "Checkout"),
  started("slip", "Print the packing slip", "Checkout"),
  one("again", "Order the same again", "Orders"),
  one("size", "Say which size fits", "Product page", BARE),
  one("photo", "Turn a photo with a finger", "Product page", {
    after: ["pay"],
  }),
  one("zoom", "Look closer at a photo", "Product page", { after: ["photo"] }),
  one("find", "Search by colour", "Search"),
  one("sort", "Sort by price", "Search", { after: ["find"] }),
  one("keep-search", "Keep a search for later", "Search", {
    after: ["sort", "pay"],
  }),
  one("track", "Follow a parcel", "Orders"),
  one("return", "Send a parcel back", "Orders", { after: ["track"] }),
  started("typo", "Mend the words of the footer", "Small things"),
  one("empty", "Say what an empty basket is", "Basket"),
  one("undo", "Bring back what was taken out", "Basket", { after: ["typo"] }),
  one("count", "Count what is in the basket", "Basket", { paused: true }),
  one("icons", "Draw the icons sharper", "Small things"),
  started("help", "Answer the first questions", "Help pages"),
  one("faq", "Group the questions", "Help pages", { after: ["help"] }),
  one("film", "Film the first order", "Help pages", { byPerson: true }),
  one("store", "Find a shop nearby", "Shops"),
  one("hours", "Show when a shop is open", "Shops", { after: ["store"] }),
  one("stars", "Give a product stars", "Reviews"),
];

/** What the plans say of those that have begun. */
const STATES: ReadonlyMap<string, PlanTaskView["state"]> = new Map([
  ["Q-pay", "person"],
]);

const PLAN = plansAnswer([
  planOf(1, "A shop that is easy to order from", [
    groupOf(
      "shop",
      "Shop",
      TASKS.map(({ key, title, taskId, waitsFor, state, byPerson }) => {
        const running = STATES.get(key) ?? "running";
        const waiting = waitsFor.length > 0 ? "waiting" : "not-started";
        return named(
          key,
          title,
          state === "started" ? running : byPerson ? "person" : waiting,
          taskId === null ? {} : { task: { id: taskId, status: "running" } },
        );
      }),
    ),
  ]),
]);

const keys = (...names: string[]) => names.map((name) => `Q-${name}`);
const next = (name: string) => ({ key: `Q-${name}`, task: null });

const MAIN = {
  name: "Main",
  paused: false,
  tasks: keys(
    "pay",
    "tax",
    "ship",
    "gift",
    "zip",
    "slip",
    "again",
    "size",
    "photo",
    "zoom",
    "find",
    "sort",
    "keep-search",
    "track",
    "return",
  ),
  next: next("again"),
  // What waits for the person holds no slot; one of the others is in a slot of Small fixes.
  slots: 4,
  running: ["t-tax", "t-ship", "t-gift", "t-zip", "t-slip"],
};
const FIXES = {
  name: "Small fixes",
  paused: false,
  tasks: keys("typo", "empty", "undo", "count", "icons"),
  next: next("empty"),
  slots: 2,
  running: ["t-typo"],
};
const DOCS = {
  name: "Help",
  paused: false,
  tasks: keys("help", "faq", "film"),
  next: next("faq"),
  slots: 2,
  running: ["t-help"],
};
const LANES = [MAIN, FIXES, DOCS];

const NONE_KEPT = { benchmarks: 0, automations: 0, repairs: 0 };
const slotsOf = (total: number, more: Partial<QueueData["slots"]> = {}) => ({
  total,
  own: true,
  ...NONE_KEPT,
  running: NONE_KEPT,
  ...more,
});

const queueOf = (more: Partial<QueueData> = {}): QueueData => ({
  now: minutesAgo(0),
  factory: { id: FACTORY, name: NAME },
  version: 41,
  paused: false,
  nextFree: { lane: "Small fixes" },
  lanes: LANES,
  backlog: keys("store", "hours", "stars"),
  drafts: [],
  slots: slotsOf(8),
  tasks: joined(TASKS).map((task) => ({
    ...task,
    canStart:
      task.state === "queued" &&
      !task.needsDetails &&
      !task.paused &&
      task.waitsFor.length === 0,
  })),
  ...more,
});

const stepsAnswer = (
  names: readonly string[],
  steps: readonly StepData[],
): [string, object] => [stepsPath(FACTORY, keys(...names)), { steps }];

/** What is asked before a move and a delete, for the rows the tests and the workbench press. */
const ASKED: readonly [string, object][] = [
  stepsAnswer(
    ["keep-search"],
    [
      { to: "top", moved: keys("find", "sort") },
      { to: "up", moved: keys("find", "sort") },
      { to: "end", moved: [] },
      { to: { lane: "Small fixes", front: true }, moved: keys("find", "sort") },
      { to: { lane: "Help", front: true }, moved: keys("find", "sort") },
      { to: "backlog", moved: [] },
    ],
  ),
  stepsAnswer(
    ["hours"],
    [
      { to: { lane: "Main", front: false }, moved: keys("store") },
      { to: { lane: "Small fixes", front: false }, moved: keys("store") },
      { to: { lane: "Help", front: false }, moved: keys("store") },
    ],
  ),
  stepsAnswer(["count"], [{ to: "up", moved: [] }]),
  [
    deletedPath(FACTORY, "Small fixes"),
    { moved: keys("empty", "undo", "count", "icons", "faq"), beside: "Main" },
  ],
];

const answers = (
  queue: QueueData,
  plans: ReadonlyMap<string, object> = PLAN,
  may: readonly [string, object][] = [...MAY_START],
): ReadonlyMap<string, object> =>
  new Map([...plans, [queuePath(FACTORY), queue], ...ASKED, ...may]);

const at = "tasks?tab=plans";
const NOTHING = {
  lanes: [],
  backlog: [],
  tasks: [],
  nextFree: null,
  slots: slotsOf(2, { own: false }),
};

/** Four slots are kept for other work; a lane has none, and one's task has begun and waits for a slot. */
const KEPT: Partial<QueueData> = {
  slots: slotsOf(8, {
    benchmarks: 1,
    automations: 2,
    repairs: 1,
    running: { benchmarks: 0, automations: 1, repairs: 0 },
  }),
  lanes: [
    { ...MAIN, slots: 3, running: ["t-tax", "t-ship", "t-gift", "t-zip"] },
    { ...FIXES, slots: 0 },
    {
      ...DOCS,
      slots: 1,
      running: [],
      next: { key: "Q-help", task: "t-help" },
    },
  ],
  nextFree: { lane: "Help" },
};

const LONG_TASKS = joined([
  one("long", LONG_WORDS, LONG_WORDS, {
    state: "started",
    taskId: "t-long",
  }),
  one("long-next", LONG_WORDS, LONG_WORDS, { after: ["long"] }),
  one(LONG, LONG, LONG_WORDS, { after: ["long-next", "long"] }),
  one("long-paused", LONG_WORDS, LONG, { paused: true }),
  one("long-aside", LONG_WORDS, LONG),
]);

/** What has changed since the details of these were written, by their keys. */
const CHECK: ReadonlyMap<string, readonly string[]> = new Map([
  [
    "Q-again",
    [
      "Q-card, which it comes after, landed in 3f9c1ab20",
      "src/orders/again.ts changed in 3f9c1ab20 (Pay with a saved card), and in 2 commits before it",
      "src/basket/lines.ts changed in 81d02c7ee (Show the tax of each line)",
    ],
  ],
  ["Q-icons", ["docs/icons.md changed in 5b7709d31 (Mend the words)"]],
  ["Q-store", ["docs/shops.md changed in 5b7709d31 (Mend the words)"]],
  [
    "Q-empty",
    ["its ticket is already on the branch it lands on, in 5b7709d31"],
  ],
]);

/** States of the Tasks page. */
export const BOARD_STATES: readonly [string, PageState][] = [
  [
    "queue-board",
    { name: "The queue", at, answers: answers(queueOf()), act: TAKES },
  ],
  [
    "queue-paused",
    {
      name: "The queue, a lane and a task paused",
      at,
      answers: answers(
        queueOf({
          paused: true,
          nextFree: null,
          lanes: [{ ...MAIN, paused: true }, FIXES, DOCS],
        }),
      ),
      act: TAKES,
    },
  ],
  [
    "queue-stopped",
    {
      name: "The queue, paused by itself after two tasks failed",
      at,
      answers: answers(
        queueOf({
          paused: true,
          stopped:
            "the last 2 tasks it started failed or could not go on within 10 minutes of their start: Q-pay as t-pay (no npm) and Q-tax as t-tax (no npm). Look at them, then run ofs queue resume",
          nextFree: null,
          tasks: queueOf().tasks.map((task) =>
            task.key === "Q-pay" || task.key === "Q-tax"
              ? {
                  ...task,
                  state: "failed" as const,
                  paused: task.key === "Q-tax",
                }
              : task,
          ),
        }),
      ),
      act: TAKES,
    },
  ],
  [
    "queue-check-again",
    {
      name: "The queue, tasks to check again",
      at,
      answers: answers(
        queueOf({
          lanes: [MAIN, { ...FIXES, next: next("icons") }, DOCS],
          tasks: queueOf().tasks.map((task) => ({
            ...task,
            canStart: task.canStart === true && task.key !== "Q-empty",
            ...(task.key === "Q-empty" && { ticketLanded: true }),
            checkAgain: [...(CHECK.get(task.key) ?? [])],
            ...(task.key === "Q-again" && {
              waitsFor: [{ key: "Q-card", title: "Keep a card", landed: true }],
            }),
          })),
        }),
      ),
      act: TAKES,
    },
  ],
  [
    "queue-reserved",
    {
      name: "The queue, slots reserved for other work",
      at,
      answers: answers(queueOf(KEPT)),
      act: TAKES,
    },
  ],
  [
    "queue-pool",
    {
      name: "The queue without lanes",
      at,
      answers: answers(
        queueOf({
          lanes: [],
          pool: {
            tasks: LANES.flatMap(({ tasks }) => tasks),
            next: next("again"),
            slots: 6,
            running: LANES.flatMap(({ running }) => running),
          },
          slots: slotsOf(8, { benchmarks: 2 }),
          nextFree: { lane: null },
        }),
      ),
      act: TAKES,
    },
  ],
  [
    "queue-empty",
    {
      name: "The queue, nothing in it",
      at,
      answers: answers(queueOf(NOTHING), plansAnswer(null)),
      act: TAKES,
    },
  ],
  [
    "queue-many-lanes",
    {
      name: "The queue, seven lanes",
      at,
      answers: answers(
        queueOf({
          lanes: [
            ...LANES.map((lane) => ({ ...lane, slots: 2 })),
            ...["Shops", "Payments", "Mail", "Speed"].map((name) => ({
              name,
              paused: false,
              tasks: [],
              next: null,
              slots: 1,
              running: [],
            })),
          ],
          slots: slotsOf(12, { repairs: 2 }),
        }),
      ),
      act: TAKES,
    },
  ],
  [
    "queue-read-only",
    {
      name: "The queue, for who may not change it",
      at,
      answers: answers(queueOf(), PLAN, []),
    },
  ],
  [
    "queue-long-names",
    {
      name: "The queue, long names in it",
      at,
      answers: answers(
        queueOf({
          lanes: [
            {
              name: LONG_WORDS,
              paused: true,
              tasks: keys("long", "long-next", LONG, "long-paused"),
              next: next("long-next"),
              slots: 1,
              running: ["t-long", "t-more"],
            },
            {
              name: LONG,
              paused: false,
              tasks: [],
              next: null,
              slots: 2,
              running: [],
            },
          ],
          slots: slotsOf(4, { automations: 1 }),
          backlog: keys("long-aside"),
          tasks: LONG_TASKS,
        }),
        plansAnswer([]),
      ),
      act: TAKES,
    },
  ],
];
