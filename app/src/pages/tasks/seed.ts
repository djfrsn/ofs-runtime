/** Made-up answers of the server for the Tasks page, one for each state. Every name is made up. */
import type {
  TaskRowView,
  TasksResponse,
} from "../../../../src/ui/server/api-types.ts";
import {
  FAILED,
  FROM_THE_LOG,
  LONG_PULL,
  MERGED,
  READY,
  RUNNING,
} from "../../data/made-up-pulls.ts";
import { madeUpMatches } from "../../data/made-up-matches.ts";
import { madeUpCost, madeUpId, minutesAgo } from "../../data/made-up.ts";
import { type MadeUpState, madeUpStates } from "../../data/made-up-states.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import { tasksPath } from "./reads.ts";

/** The first factory of the made-up server, whose tasks every state lists. */
export const FACTORY = { id: madeUpId("storefront", 0), name: "storefront" };

const HOUR = 60;
const DAY = 24 * HOUR;

export const task = (
  id: string,
  minutes: number,
  other: Partial<TaskRowView> = {},
): TaskRowView => ({
  factory: FACTORY,
  id: `t-${id}`,
  title: "Made up",
  status: "running",
  createdAt: minutesAgo(minutes),
  statusSince: other.finishedAt ?? minutesAgo(minutes / 2),
  cost: madeUpCost(0.71),
  rework: 0,
  startedBy: {
    kind: "manual",
    by: { kind: "person", name: "sam", via: "control-room" },
  },
  ...other,
});

const byIssues = { kind: "trigger", automation: "issues", key: "412" } as const;

/** Some turns reported no cost: the sum is a lower bound. */
const atLeast = (usd: number) => madeUpCost(usd, { notReported: 2 });

const HELD = {
  kind: "no-agent",
  message: "No agent is named that may do its next turn",
  since: minutesAgo(5),
};

/** One row of each kind the list can show, in the order of the design. */
export const EACH: TaskRowView[] = [
  task("gate", 12, {
    name: "checkout-limits",
    ticket: "X-checkout",
    title: "Limit the items of one checkout",
    status: "waiting_gate",
    stage: "scoping",
    cost: atLeast(0.38),
  }),
  task("held", 34, {
    name: "gift-message",
    title: "Let a buyer add a gift message",
    status: "running",
    stage: "spec",
    cost: atLeast(0.21),
    holds: [HELD],
  }),
  task("run", 18, {
    name: "search-index",
    title: "Build the search index at night",
    stage: "implement",
    startedBy: byIssues,
  }),
  task("retry", 41, {
    name: "price-rounding",
    title: "Round prices the same way everywhere",
    status: "waiting_retry",
    stage: "wait-for-ci",
    retryDueAt: minutesAgo(-3),
    waiting: "landing: 2 checks of the pull request are not done",
    cost: madeUpCost(1.05),
    pull: RUNNING,
    startedBy: byIssues,
  }),
  task("review", 2 * HOUR, {
    name: "address-book",
    title: "Keep more than one address for a buyer",
    stage: "wait-for-review",
    cost: atLeast(6.2),
    pull: READY,
    rework: 2,
    startedBy: byIssues,
  }),
  task("again", 52, {
    name: "order-export",
    title: "Export orders as a spreadsheet",
    stage: "implement",
    cost: madeUpCost(1.48),
    pull: FROM_THE_LOG,
    rework: 1,
    startedBy: byIssues,
  }),
  task("queued", 4, {
    name: "stock-alerts",
    title: "Tell a buyer when an item is back",
    status: "queued",
    cost: madeUpCost(null),
  }),
  task("done", 3 * HOUR, {
    name: "invoice-footer",
    title: "Put the tax number in the invoice footer",
    status: "completed",
    stage: "deliver",
    finishedAt: minutesAgo(HOUR),
    cost: madeUpCost(3.4),
    pull: MERGED,
  }),
  task("failed", DAY + HOUR, {
    name: "image-resize",
    title: "Resize product images when they are uploaded",
    status: "failed",
    stage: "security-check",
    finishedAt: minutesAgo(DAY),
    failureReason: "the check unit-tests failed 3 times",
    cost: madeUpCost(2.31),
    pull: FAILED,
    rework: 2,
  }),
  task("resolved", 3 * DAY, {
    name: "coupon-codes",
    title: "Accept one coupon code for each order",
    status: "failed",
    stage: "implement",
    finishedAt: minutesAgo(3 * DAY - HOUR),
    failureReason: "the visit limit of implement was reached",
    cost: madeUpCost(4.12),
    resolved: {
      commit: "4f1c2d9a8b7e6f5041322314051607f8a9b0c1d2",
      repo: "example-org/storefront",
      note: "finished the last check by hand",
      by: "human",
      at: minutesAgo(2 * DAY),
      actor: { kind: "person", name: "release-desk", via: "cli" },
    },
    stepIns: 3,
    finishedByHand: {
      at: minutesAgo(2 * DAY),
      commit: "4f1c2d9a8b7e6f5041322314051607f8a9b0c1d2",
      repo: "example-org/storefront",
    },
  }),
  task("cancelled", 5 * DAY, {
    name: "wishlist",
    title: "Try a wishlist on the product page",
    status: "cancelled",
    stage: "spec",
    finishedAt: minutesAgo(5 * DAY - 20),
    cost: madeUpCost(0.42),
  }),
];

export const answerOf = (
  tasks: TaskRowView[],
  other: Partial<TasksResponse> = {},
): TasksResponse => ({
  now: minutesAgo(0),
  tasks,
  factories: [FACTORY],
  stages: [
    ...new Set(
      tasks.flatMap(({ stage }) => (stage === undefined ? [] : stage)),
    ),
  ].toSorted(),
  runtimeAlive: true,
  definitions: {
    rework: "Rework is how often a task was sent back.",
  },
  ...other,
});

/** What the made-up server answers to the page's one question. */
const answers = (answer: TasksResponse) =>
  new Map([[tasksPath(FACTORY.id), answer]]);

export const ONE_OF_EACH = answers(answerOf(EACH));
/** The failed one and the cancelled one each have a commit that seems to hold their work. */
export const LOOK_FINISHED = answers(
  answerOf(
    EACH.map((one) => {
      const [found] = madeUpMatches(1);
      return found !== undefined && ["t-failed", "t-cancelled"].includes(one.id)
        ? { ...one, looksFinished: found.match }
        : one;
    }),
  ),
);

/** One of each kind, and one whose worker asked for a decision. */
export const WITH_BLOCKED: TaskRowView[] = [
  ...EACH,
  task("blocked", 26, {
    name: "nightly-index",
    title: "Build the index from the right table",
    status: "waiting_gate",
    stage: "implement",
    blocked: true,
    startedBy: byIssues,
  }),
];

export const BLOCKED = answers(answerOf(WITH_BLOCKED));

/** Tasks that ended in each way a task can be finished or found. */
export const FINISHED = answers(
  answerOf([
    ...EACH,
    task("merged", 4 * HOUR, {
      name: "sales-tax",
      title: "Show the sales tax of each line",
      status: "completed",
      stage: "deliver",
      finishedAt: minutesAgo(2 * HOUR),
      cost: madeUpCost(1.1),
      rework: 1,
      stepIns: 1,
      finishedByHand: { at: minutesAgo(3 * HOUR) },
    }),
    task("helped", 6 * HOUR, {
      name: "empty-cart",
      title: "Say what to do with an empty cart",
      status: "completed",
      stage: "deliver",
      finishedAt: minutesAgo(5 * HOUR),
      stepIns: 2,
    }),
    task("found", 2 * DAY, {
      name: "order-notes",
      title: "Keep the notes of an order",
      status: "failed",
      stage: "review",
      finishedAt: minutesAgo(DAY),
      failureReason: "the visit limit of review was reached",
      resolved: {
        commit: "9c41e7a05b1d3f7788990011223344556677aabb",
        repo: "example-org/storefront",
        note: "its work is in main at 9c41e7a05b1d: the commit names the task",
        by: "runtime",
        at: minutesAgo(HOUR),
        actor: { kind: "runtime", name: "runtime", via: "runtime" },
      },
    }),
  ]),
);

const SIX_STATES: readonly MadeUpState[] = [
  "Planned",
  "Built",
  "Tested",
  "Reviewed",
  "Merged",
  "Done",
].map((name) => [name, [name.toLowerCase()]]);
const LONG_STATES: readonly MadeUpState[] = [
  [LONG, ["test"]],
  ["Done", ["+checks"]],
];

/** How far each is in the states of its factory; the last two have others, and one has none. */
export const IN_STATES: TaskRowView[] = [
  task("state1", 6, {
    title: "Keep heading anchors in exported HTML",
    stage: "browser-tests",
    states: madeUpStates("or- -- --"),
  }),
  task("state2", 40, {
    title: "Match note tags in the palette",
    status: "waiting_gate",
    stage: "approve-merge",
    states: madeUpStates("ooo w- --"),
  }),
  task("state3", HOUR, {
    title: "Restore preview scroll after an edit",
    status: "completed",
    stage: "merge",
    finishedAt: minutesAgo(20),
    states: madeUpStates("ooo oo o-"),
  }),
  task("state4", 2 * HOUR, {
    title: "Add wiki-link autocomplete to the editor",
    status: "completed",
    stage: "merge",
    finishedAt: minutesAgo(HOUR),
    states: madeUpStates("ooo oo f-"),
    pull: MERGED,
  }),
  task("state5", DAY, {
    title: "Add a push opt-in prompt",
    status: "completed",
    stage: "merge",
    finishedAt: minutesAgo(20 * HOUR),
    states: madeUpStates("ooo oo oo"),
  }),
  task("state6", DAY + HOUR, {
    title: "Say which tag a note has",
    status: "completed",
    stage: "merge",
    finishedAt: minutesAgo(DAY),
  }),
  task("state7", 2 * DAY, {
    title: "Sort the tags by use",
    stage: "reviewed",
    states: madeUpStates("o o o r - -", SIX_STATES),
  }),
  task("state8", 3 * DAY, {
    title: "Fold a long list of tags",
    status: "failed",
    stage: "checks",
    failureReason: "the check unit-tests failed 3 times",
    states: madeUpStates("o -", LONG_STATES),
  }),
];

export const WITH_STATES = answers(answerOf(IN_STATES));

/** One of each kind, and one that a loop started for a commit and that waits for its next attempt after people stepped in. */
export const LONG_FACTS = answers(
  answerOf([
    task("heal", 9, {
      ticket: "X-date-test",
      title: "Mend the date test that fails after midnight",
      status: "waiting_retry",
      stage: "wait-for-ci",
      retryDueAt: minutesAgo(-12),
      rework: 2,
      stepIns: 2,
      pull: RUNNING,
      startedBy: {
        kind: "trigger",
        automation: "self-healing",
        key: "4f1c2d9a8b7e6f50",
      },
    }),
    ...EACH,
  ]),
);

export const NO_TASK = answers(answerOf([]));

export const NO_TASK_NO_RUNNER = answers(answerOf([], { runtimeAlive: false }));

/** Tasks that were running when the runner stopped. */
export const RUNNER_STOPPED = answers(
  answerOf(
    EACH.filter(
      ({ status }) => status === "running" || status === "queued",
    ).map((one) => ({ ...one, doing: { kind: "offline" as const } })),
    { runtimeAlive: false },
  ),
);

export const LONG_NAMES = answers(
  answerOf(
    EACH.map((one, at) => ({
      ...one,
      name: at % 2 === 0 ? UNBROKEN : LONG,
      ...(at % 2 === 0 && { pull: LONG_PULL }),
      ...(one.stage !== undefined && { stage: UNBROKEN }),
      startedBy: { kind: "trigger", automation: UNBROKEN, key: LONG },
      cost: madeUpCost(12_345.67, { notReported: 1 }),
      rework: one.rework * 1000,
    })),
  ),
);

/** A server of a version that says less, and tasks that have no name, key or stage. */
export const FIELDS_ABSENT = answers(
  answerOf(
    EACH.map(({ factory, id, title, status, createdAt, rework }) => ({
      factory,
      id,
      title,
      status,
      createdAt,
      rework,
      cost: madeUpCost(null, { notReported: 3 }),
    })),
  ),
);

const STATUSES = [
  "completed",
  "completed",
  "completed",
  "failed",
  "cancelled",
  "running",
  "queued",
] as const;

/** That many tasks, a minute apart, most of them finished. */
export const manyTasks = (count: number): TaskRowView[] =>
  Array.from({ length: count }, (_, at) => {
    const status = STATUSES[at % STATUSES.length] ?? "completed";
    return task(`many${at}`, at + 1, {
      name: `task-${count - at}`,
      title: `Made-up task ${count - at}`,
      status,
      ...(status !== "queued" && { stage: "implement" }),
      cost: madeUpCost((at % 97) / 10 + 0.1),
      rework: at % 11 === 0 ? 1 : 0,
      ...(at % 5 === 0 && { startedBy: byIssues }),
    });
  });

export const FIVE_THOUSAND = answers(answerOf(manyTasks(5000)));

/** The ids a link from elsewhere chose. */
export const CHOSEN_IDS = ["t-failed", "t-resolved"];
