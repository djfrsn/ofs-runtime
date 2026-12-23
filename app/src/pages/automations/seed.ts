/** Made-up answers of the server for the Automations page, one for each state. Every name is made up. */
import type {
  AutomationPollsResponse,
  AutomationPollView,
  AutomationsResponse,
  AutomationView,
} from "../../../../src/ui/server/api/automations-types.ts";
import { madeUpId, minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";

/** The factory the made-up server opens a page of. */
export const SHOP = { id: madeUpId("storefront", 0), name: "storefront" };

const NOW = minutesAgo(0);
const HEAD = { now: NOW, polling: true, factory: SHOP };

const poll = (
  minutes: number,
  more: Partial<AutomationPollView> = {},
): AutomationPollView => ({
  at: minutesAgo(minutes),
  result: "ok",
  exitCode: 0,
  items: 3,
  new: 0,
  started: [],
  held: [],
  refused: [],
  skipped: [],
  ...more,
});

const FAILED = poll(17, {
  result: "failed",
  exitCode: 1,
  items: 0,
  reason: "exit 1",
  output: "error: API rate limit exceeded\n<b>not markup</b>",
});

/** The polls of `issues`, newest first: one that started a task, one that failed, one with much to say. */
const POLLS: readonly AutomationPollView[] = [
  poll(2, {
    refused: [{ key: "#85", reason: "no slot is free" }],
  }),
  poll(7, {
    new: 1,
    started: [
      {
        key: "#88",
        taskId: "t-88",
        title: "Export drops footnotes in nested lists",
        status: "running",
      },
    ],
    refused: [{ key: "#85", reason: "no slot is free" }],
    held: ["#90", "#91"],
    skipped: [{ key: "#86", by: "robin/r-1c2d", since: minutesAgo(90) }],
    claims: { renewed: 1, ended: 1, lost: 0, problems: [] },
  }),
  poll(12, { items: 2 }),
  FAILED,
  poll(22, { items: 2 }),
  poll(27, {
    items: 2,
    new: 1,
    started: [
      {
        key: "#87",
        taskId: "t-87",
        title: "Table alignment lost on paste",
        status: "completed",
      },
    ],
  }),
  poll(32, { items: 1 }),
  poll(37, { items: 1 }),
];

const [LAST] = POLLS;
const LAST_TASK = POLLS.find((one) => one.started.length > 0);

const ISSUES: AutomationView = {
  name: "issues",
  title: "Issues labelled factory",
  about: "An issue of the repository was labelled for the factory.",
  file: "automations/issues/automation.md",
  kind: "poll",
  enabled: true,
  polled: true,
  schedule: ["*/5 * * * *"],
  hooks: [],
  armedAt: minutesAgo(3 * 24 * 60),
  run: "node source/list.mjs",
  claim: "node source/claim.mjs",
  leaseSeconds: 86_400,
  maxItems: 2,
  timeoutSeconds: 60,
  stage: "triage",
  nextDue: minutesAgo(-3),
  failedInRow: 0,
  failedInRowAtLeast: false,
  ...(LAST !== undefined && { lastPoll: LAST }),
  ...(LAST_TASK !== undefined && { lastTask: LAST_TASK }),
};

const REVIEWS: AutomationView = {
  name: "reviews",
  about: "A pull request asks for a review.",
  file: "automations/reviews/automation.md",
  kind: "poll",
  enabled: true,
  polled: true,
  schedule: ["0 * * * *"],
  hooks: [],
  run: "node source/reviews.mjs",
  maxItems: 20,
  timeoutSeconds: 120,
  nextDue: minutesAgo(-18),
  lastPoll: { ...FAILED, at: minutesAgo(42) },
  failedInRow: 3,
  failedInRowAtLeast: true,
};

const ASLEEP: AutomationView = {
  name: "stale-branches",
  about: "A branch has had no commit for a month.",
  file: "automations/stale-branches/automation.md",
  kind: "poll",
  enabled: false,
  polled: false,
  schedule: ["@daily"],
  hooks: [],
  failedInRow: 0,
  failedInRowAtLeast: false,
};

const NIGHTLY: AutomationView = {
  name: "nightly-scoring",
  title: "Nightly scoring pass",
  about: "Score a sample of the day's tasks.",
  file: "automations/nightly-scoring/automation.md",
  kind: "schedule",
  enabled: true,
  polled: false,
  schedule: ["0 23 * * *"],
  hooks: [],
  failedInRow: 0,
  failedInRowAtLeast: false,
};

const PUSHED: AutomationView = {
  name: "on-push",
  title: "On push to main",
  about: "Review the pushed commits.",
  file: "automations/on-push/automation.md",
  kind: "hook",
  enabled: true,
  polled: false,
  schedule: [],
  hooks: ["github push"],
  failedInRow: 0,
  failedInRowAtLeast: false,
};

const FIVE = [ISSUES, NIGHTLY, PUSHED, REVIEWS, ASLEEP];

export const LIST: AutomationsResponse = {
  ...HEAD,
  claimant: "robin/r-9f3a",
  automations: FIVE,
};

export const NO_RUNNER: AutomationsResponse = {
  ...LIST,
  polling: false,
  automations: FIVE.map(({ nextDue: _, ...rest }) => rest),
};

export const NONE: AutomationsResponse = { ...HEAD, automations: [] };

export const NOT_READ: AutomationsResponse = {
  ...HEAD,
  automations: [],
  problem:
    "the factory does not validate (2 errors), so ofs start polls none of its automations",
};

const LONG_ONE: AutomationView = {
  ...ISSUES,
  name: UNBROKEN,
  title: LONG,
  about: `${LONG} ${UNBROKEN}`,
  file: `automations/${UNBROKEN}/automation.md`,
  schedule: ["*/7 3-9 * * 1-5", "@weekly"],
  run: `node ${UNBROKEN}.mjs --label ${LONG}`,
  lastPoll: {
    ...FAILED,
    reason: `${LONG} ${UNBROKEN}`,
    output: `${LONG}\n`.repeat(40),
  },
  failedInRow: 1,
};

export const LONG_NAMES: AutomationsResponse = {
  ...HEAD,
  automations: [LONG_ONE, REVIEWS],
};

/** The name in the address of the long one. */
export const LONG_NAME = UNBROKEN;

const one = (
  automation: AutomationView,
  polls: readonly AutomationPollView[],
  more: Partial<AutomationPollsResponse> = {},
): AutomationPollsResponse => ({
  ...HEAD,
  claimant: "robin/r-9f3a",
  automation,
  polls: [...polls],
  total: polls.length,
  limit: 20,
  day: {
    polls: polls.length,
    failed: polls.filter(({ result }) => result === "failed").length,
  },
  ...more,
});

export const ONE = one(ISSUES, POLLS);
/** More polls are kept than are shown. */
export const ONE_MORE = one(ISSUES, POLLS, {
  total: 288,
  day: { polls: 288, failed: 1 },
});
/** What the server gives when forty more are asked for: the same polls, and twelve before them. */
export const ONE_OLDER = one(
  ISSUES,
  [
    ...POLLS,
    ...Array.from({ length: 12 }, (_, at) => poll(42 + at * 5, { items: 1 })),
  ],
  { total: 288, limit: 60, day: { polls: 288, failed: 1 } },
);
export const ONE_NEVER = one(
  (({ lastPoll: _, ...rest }) => ({
    ...rest,
    failedInRow: 0,
    failedInRowAtLeast: false,
  }))(REVIEWS),
  [],
);
export const ONE_FAILING = one(
  REVIEWS,
  [42, 102, 162].map((minutes) => ({ ...FAILED, at: minutesAgo(minutes) })),
);
export const ONE_SCHEDULE = one(NIGHTLY, []);
export const ONE_NO_RUNNER = one(
  (({ nextDue: _, ...rest }) => rest)(ISSUES),
  POLLS,
  { polling: false },
);
export const ONE_LONG = one(LONG_ONE, [
  LONG_ONE.lastPoll ?? FAILED,
  poll(9, {
    new: 1,
    started: [{ key: UNBROKEN, taskId: "t-90", title: LONG, status: "queued" }],
    refused: [{ key: LONG, reason: `${LONG} ${UNBROKEN}` }],
  }),
]);
