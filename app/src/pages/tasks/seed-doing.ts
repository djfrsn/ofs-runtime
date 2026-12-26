/** One made-up task in each state that its card has words of its own for. */
import type { TaskRowView } from "../../../../src/ui/server/api-types.ts";
import type { TaskDoingView } from "../../../../src/ui/server/api/doing-types.ts";
import { madeUpPull, MERGED } from "../../data/made-up-pulls.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { tasksPath } from "./reads.ts";
import { answerOf, FACTORY, task } from "./seed.ts";

const HOUR = 60;
const DAY = 24 * HOUR;

const IMPLEMENTER = {
  worker: "implementer",
  adapter: "claude-code",
  model: "claude-opus-5-6",
} as const;

const seconds = (count: number) => minutesAgo(count / 60);

const TESTS = {
  kind: "execute",
  what: "npx vitest run test/index.test.ts",
} as const;

const CHECKED = madeUpPull(143, {
  checks: ["a", "b", "c", "d", "e", "f"].map((name, at) => ({
    name,
    state: at < 4 ? "passed" : "running",
  })),
});

const doing = (
  id: string,
  title: string,
  now: TaskDoingView | undefined,
  other: Partial<TaskRowView> = {},
): TaskRowView =>
  task(id, 21, {
    title,
    stage: "implement",
    ...(now !== undefined && { doing: now }),
    ...other,
  });

const RUNNING: TaskRowView[] = [
  doing("agent", "Build the search index at night", {
    kind: "agent",
    since: minutesAgo(14),
    ...IMPLEMENTER,
    call: { ...TESTS, at: seconds(8) },
  }),
  doing("quiet", "Export orders as a spreadsheet", {
    kind: "agent",
    since: minutesAgo(21),
    ...IMPLEMENTER,
    call: { ...TESTS, at: minutesAgo(9), endedAt: minutesAgo(6) },
  }),
  doing("check", "Sort the wishlist", {
    kind: "checks",
    since: seconds(40),
    name: "browser",
    done: 0,
    of: 1,
  }),
  doing("checks", "Say what to do with an empty cart", {
    kind: "checks",
    since: minutesAgo(2),
    name: "browser",
    done: 2,
    of: 3,
  }),
  doing("fixing", "Resize product images", {
    kind: "agent",
    since: minutesAgo(3),
    ...IMPLEMENTER,
    again: { kind: "check", name: "browser", attempt: 2, of: 3 },
  }),
  doing(
    "in-review",
    "Keep more than one address",
    {
      kind: "agent",
      since: minutesAgo(5),
      worker: "reviewer",
      adapter: "codex",
      model: "gpt-6.3-astra",
      round: 2,
    },
    { stage: "review" },
  ),
  doing("back", "Show the sales tax of each line", {
    kind: "agent",
    since: minutesAgo(4),
    ...IMPLEMENTER,
    again: { kind: "review", points: 3 },
  }),
  doing(
    "forge",
    "Accept one coupon code",
    { kind: "pull-checks", since: minutesAgo(7) },
    { stage: "land", status: "waiting_retry", pull: CHECKED },
  ),
  doing(
    "forge-again",
    "Keep the notes of an order",
    { kind: "pull-checks", since: minutesAgo(2), again: "browser-linux" },
    { stage: "land", status: "waiting_retry", pull: CHECKED },
  ),
  doing(
    "land-wait",
    "Limit the items of one checkout",
    {
      kind: "land-wait",
      since: minutesAgo(11),
      after: "Round prices the same way everywhere",
    },
    { stage: "land", status: "waiting_retry", pull: CHECKED },
  ),
  doing(
    "landing",
    "Round prices the same way everywhere",
    { kind: "landing", since: minutesAgo(3), checking: true },
    { stage: "land", pull: CHECKED },
  ),
  doing(
    "landed",
    "Tell a buyer when an item is back",
    { kind: "landed", since: seconds(12) },
    { stage: "land", pull: MERGED },
  ),
  doing("machine", "Put the tax number in the footer", {
    kind: "machine",
    since: minutesAgo(4),
    next: "browser",
  }),
  doing(
    "limit",
    "Try a wishlist on the product page",
    {
      kind: "limit",
      since: minutesAgo(38),
      adapter: "claude-code",
      what: "weekly limit",
      resetsAt: minutesAgo(-228),
    },
    { status: "waiting_retry", retryDueAt: minutesAgo(-228) },
  ),
  doing(
    "attempt",
    "Send the newsletter",
    { kind: "command", since: minutesAgo(6), note: "the shop is closed" },
    { status: "waiting_retry", stage: "land" },
  ),
  doing("paused", "Count the visits of a page", { kind: "offline" }),
];

const OTHERS: TaskRowView[] = [
  doing(
    "question",
    "Let a buyer add a gift message",
    {
      kind: "gate",
      since: minutesAgo(6),
      question: "May a gift message be longer than two hundred letters?",
    },
    { status: "waiting_gate", stage: "scoping" },
  ),
  doing(
    "merge",
    "Name the currency in the message",
    { kind: "merge", since: minutesAgo(3) },
    { status: "waiting_retry", stage: "land" },
  ),
  doing("held", "Print a packing slip", undefined, {
    holds: [
      {
        kind: "no-agent",
        message: "No agent is named that may do its next turn",
        since: minutesAgo(5),
      },
    ],
  }),
  task("queued", 4, { title: "Stock alerts", status: "queued" }),
  task("offline", 18, {
    title: "Weekly sales by mail",
    status: "queued",
    doing: { kind: "offline" },
  }),
  doing(
    "failed",
    "Search by the maker's number",
    { kind: "check-failed", name: "browser", attempts: 3 },
    {
      status: "failed",
      finishedAt: minutesAgo(2 * HOUR),
      failureReason: "the check browser failed 3 times",
    },
  ),
  doing(
    "cancelled",
    "Rate a shop",
    { kind: "cancelled", reason: "The shop has ratings already", by: "sam" },
    { status: "cancelled", finishedAt: minutesAgo(DAY + HOUR) },
  ),
  doing("done", "Remember the last address", undefined, {
    status: "completed",
    stage: "land",
    finishedAt: minutesAgo(3 * HOUR),
    pull: MERGED,
  }),
];

export const EVERY_MOMENT = new Map([
  [tasksPath(FACTORY.id), answerOf([...RUNNING, ...OTHERS])],
]);
