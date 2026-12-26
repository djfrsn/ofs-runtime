/** The made-up tasks and visits that the states of a task's course are put together from. Every name is made up. */
import type {
  CourseCommandRunView,
  CourseVisitView,
  TaskCourseResponse,
} from "../../../../src/ui/server/api/course-types.ts";
import type { TaskPullRequestsResponse } from "../../../../src/ui/server/api/pull-requests-types.ts";
import type { AnsweredGateView } from "../../../../src/ui/server/api-types.ts";
import { madeUpCost, madeUpGate, minutesAgo } from "../../data/made-up.ts";
import { LONG } from "../../kit/samples.ts";
import type { PageState } from "../bench.ts";
import type { MapData } from "./reads.ts";
import { answer, made, planGate, task, taskPath, visit } from "./seed.ts";
import type { TaskDetailView } from "./seed-types.ts";

const SHOP = task("t-x", {}).factory;
export const REPO = "example-org/storefront";
export const PULL = "https://github.com/example-org/storefront/pull/132";

/** The commit the task pushed last. */
export const PUSHED = "7c2e9a1f00aa12";

const PULLED = {
  url: PULL,
  number: 132,
  base: "main",
  head: "ofs/t-pull1",
  draft: false,
  action: "opened",
} as const;

const stage = (name: string, gates: string[] = [], worker = true) => ({
  name,
  ...(worker && { worker: `${name}-worker`, model: "sonnet" }),
  kind: "leaf" as const,
  maxVisits: 4,
  maxAttempts: 2,
  gates: gates.map((gate) => ({ name: gate })),
});

/** A factory that tests by a command, delivers a pull request and lands it by a command. */
const MAP = {
  blueprint: {
    scopes: [
      {
        name: "root",
        stages: [
          "implement",
          "unit-tests",
          "review",
          "deliver",
          "ship",
          "land",
        ],
        start: [{ to: "implement" }],
      },
    ],
    stages: [
      stage("implement"),
      stage("unit-tests", [], false),
      stage("review"),
      stage("deliver"),
      stage("ship", ["ship"]),
      stage("land", [], false),
    ],
  },
} satisfies MapData;

/** A visit the runtime worked itself: no worker, no turn, no cost. */
export const own = (name: string, from: number, to?: number, other = {}) => {
  const {
    worker: _,
    adapter: __,
    model: ___,
    ...rest
  } = visit(name, from, to, {
    turns: 0,
    cost: madeUpCost(null),
    ...other,
  });
  return rest;
};

/** A run of a command that began that many minutes ago. */
export const run = (
  number: number,
  from: number,
  other: Partial<CourseCommandRunView> = {},
): CourseCommandRunView => ({
  run: number,
  startedAt: minutesAgo(from),
  endedAt: minutesAgo(from),
  exitCode: 75,
  result: "retry",
  durationMs: 2000,
  event: `e-run${number}`,
  ...other,
});

export const TESTED: Omit<CourseVisitView, "n" | "seq"> = {
  stage: "unit-tests",
  visit: 1,
  startedAt: minutesAgo(31),
  command: {
    command: "npm test",
    runs: [
      run(1, 31, {
        endedAt: minutesAgo(30),
        exitCode: 0,
        result: "success",
        durationMs: 38_000,
      }),
    ],
    committed: false,
  },
};

export const REVIEWED: Omit<CourseVisitView, "n" | "seq"> = {
  stage: "review",
  visit: 1,
  startedAt: minutesAgo(27),
  review: {
    round: 1,
    tier: "medium",
    tierReasons: ["no rule matched: the factory default is medium"],
    reviewer: {
      adapter: "codex",
      model: "gpt-terra",
      independence: "other model",
    },
    verdict: "approved",
    criteria: [
      {
        id: "C1",
        met: true,
        evidence: "jobs/index.ts builds the index at 02:00.",
      },
      {
        id: "C2",
        met: true,
        evidence: "The swap is covered by index.test.ts.",
      },
    ],
    findings: [],
    // The review comes before the delivery: there is no pull request to post it on yet.
    postFailed: {
      cause: "no-pull-request",
      reason: "the task has no pull request yet",
    },
  },
};

export const delivered = (
  id: string,
  from: number,
): Omit<CourseVisitView, "n" | "seq"> => ({
  stage: "deliver",
  visit: 1,
  startedAt: minutesAgo(from),
  delivery: {
    repository: REPO,
    branch: `ofs/${id}`,
    base: "main",
    syncs: [
      {
        at: minutesAgo(from),
        outcome: "merged",
        base: "main",
        target: "b0b4634d1e2f30",
        merged: PUSHED,
        conflicts: [],
        conflictCount: 0,
        overlapCount: 1,
        durationMs: 38_000,
      },
    ],
    pushed: {
      at: minutesAgo(from),
      branch: `ofs/${id}`,
      commit: PUSHED,
    },
    pullRequest: {
      at: minutesAgo(from),
      action: "opened",
      url: PULL,
      number: 132,
      base: "main",
      head: `ofs/${id}`,
      draft: false,
    },
    stack: ["https://github.com/example-org/storefront/pull/129", PULL],
    artifacts: [
      { name: "review.md", kind: "document", published: true },
      {
        name: "proof.html",
        kind: "proof",
        published: false,
        reason: "too large",
      },
    ],
  },
});

/** The visits of a course, numbered as the task's visits are. */
const course = (
  visits: readonly (Omit<CourseVisitView, "n" | "seq"> | undefined)[],
): TaskCourseResponse => ({
  visits: visits.map((one, at) => ({
    n: at + 1,
    seq: at * 10 + 1,
    stage: "",
    visit: 1,
    startedAt: minutesAgo(0),
    ...one,
  })),
});

export const state = (
  name: string,
  view: TaskDetailView,
  visits: Parameters<typeof course>[0],
  /** What the forge says of its pull request; a server without that read says it has none. */
  pulls?: TaskPullRequestsResponse,
): PageState => {
  const { at, answers } = made(view, MAP);
  return {
    name,
    at,
    answers: new Map<string, object>([
      ...answers,
      [taskPath(view.id), answer(view)],
      [`${taskPath(view.id)}/course`, course(visits)],
      ...(pulls === undefined
        ? []
        : [[`${taskPath(view.id)}/pull-requests`, pulls] as const]),
    ]),
  };
};

const shipped: AnsweredGateView = {
  ...planGate,
  id: "g-ship0",
  stage: "ship",
  gate: "ship",
  question: "Ship this change?",
  openedAt: minutesAgo(9),
  answeredAt: minutesAgo(8),
  choice: "ship",
};

const START = [
  visit("implement", 52, 31, { turns: 5, cost: madeUpCost(0.96) }),
  own("unit-tests", 31, 30),
  visit("review", 27, 12, {
    reviewer: { adapter: "codex", model: "gpt-terra" },
  }),
];

const base = (id: string, other: Partial<TaskDetailView>) =>
  task(id, {
    position: { scopes: [], phase: "stage", stage: other.stage ?? "deliver" },
    answeredGates: [],
    ...other,
  });

export const DELIVERED = base("t-pull1", {
  status: "completed",
  stage: "deliver",
  statusSince: minutesAgo(10),
  finishedAt: minutesAgo(10),
  visits: { implement: 1, "unit-tests": 1, review: 1, deliver: 1 },
  stageVisits: [
    ...START,
    visit("deliver", 11, 10, { turns: 1, cost: madeUpCost(0.05) }),
  ],
  delivery: PULLED,
});

export const FAILED = base("t-pull2", {
  status: "failed",
  stage: "deliver",
  statusSince: minutesAgo(10),
  finishedAt: minutesAgo(10),
  failureReason: "the delivery of deliver failed: the remote refused the push",
  visits: { implement: 1, "unit-tests": 1, review: 1, deliver: 1 },
  stageVisits: [...START, own("deliver", 11, 10)],
});

export const CONFLICT_FILES = ["src/search/index.ts", "src/search/swap.ts"];

export const CONFLICT = base("t-pull3", {
  status: "running",
  stage: "review",
  position: { scopes: [], phase: "stage", stage: "review" },
  visits: { implement: 2, "unit-tests": 1, review: 2, deliver: 2 },
  stageVisits: [
    ...START,
    own("deliver", 11, 10),
    visit("implement", 10, 6, { visit: 2, turns: 2, cost: madeUpCost(0.31) }),
    own("deliver", 6, 5, { visit: 2 }),
    visit("review", 1, undefined, { visit: 2, turns: 1 }),
  ],
  delivery: PULLED,
});

export const LOOP = base("t-pull4", {
  status: "waiting_gate",
  stage: "ship",
  position: { scopes: [], phase: "gate", stage: "ship" },
  visits: { implement: 2, "unit-tests": 1, review: 3, deliver: 0, ship: 1 },
  stageVisits: [
    ...START,
    visit("implement", 12, 8, { visit: 2, turns: 3, cost: madeUpCost(0.4) }),
    visit("review", 8, 5, {
      visit: 2,
      reviewer: { adapter: "codex", model: "gpt-terra" },
    }),
    visit("review", 5, 5, { visit: 3, turns: 0, reviewSkipped: "low risk" }),
    visit("ship", 5, 4, { turns: 1 }),
  ],
  openGates: [
    madeUpGate(SHOP, "pull4", {
      id: "g-ship4",
      taskId: "t-pull4",
      stage: "ship",
      gate: "ship",
      question: "Ship this change?",
      presented: "The index is built at night and swapped when whole.",
      answers: ["ship", "rework"],
      openedAt: minutesAgo(4),
      answerCommands: ["ofs answer g-ship4 ship", "ofs answer g-ship4 rework"],
    }),
  ],
});

/** Thirteen runs, two minutes apart, the last 48 seconds ago. */
const RUNS = Array.from({ length: 13 }, (_, at) => run(at + 1, 26 - at * 2));

/** What one wait differs in from the landing that is seeded. */
interface WaitChange {
  readonly note?: string;
  readonly maxRuns?: number;
  /** The waiting has no end. */
  readonly noLimit?: boolean;
}

export const waiting = (
  change: WaitChange = {},
): Omit<CourseVisitView, "n" | "seq"> => ({
  stage: "land",
  visit: 1,
  startedAt: minutesAgo(26),
  command: {
    command: "node factory/land/queue.mjs",
    runs: RUNS,
    committed: false,
    wait: {
      at: minutesAgo(2),
      intervalSeconds: 120,
      dueAt: new Date(Date.parse(minutesAgo(0)) + 72_000).toISOString(),
      firstStartedAt: minutesAgo(26),
      note: change.note ?? "landing: in the merge queue",
      ...(change.noLimit !== true && { timeoutSeconds: 7200 }),
      ...(change.maxRuns !== undefined && { maxRuns: change.maxRuns }),
    },
  },
});

/** The same beginning, that many minutes earlier: the landing has waited since. */
const EARLY = 30;
const early = (at: string) =>
  new Date(Date.parse(at) - EARLY * 60_000).toISOString();
export const TESTED_EARLY = { ...TESTED, startedAt: early(TESTED.startedAt) };
export const REVIEWED_EARLY = {
  ...REVIEWED,
  startedAt: early(REVIEWED.startedAt),
};

export const LIMITED = base("t-limit1", {
  status: "waiting_retry",
  stage: "implement",
  statusSince: minutesAgo(26),
  doing: {
    kind: "limit",
    since: minutesAgo(26),
    adapter: "claude-code",
    what: "weekly limit",
  },
  waiting:
    "claude-code has reached its weekly limit until Thu, Dec 24, 11:00 PST; goes on by itself then",
  retryDueAt: new Date(Date.parse(minutesAgo(0)) + 8 * 3_600_000).toISOString(),
  visits: { implement: 1 },
  stageVisits: [visit("implement", 52, undefined, { turns: 1 })],
});

export const LANDING = base("t-land1", {
  status: "waiting_retry",
  stage: "land",
  position: { scopes: [], phase: "stage", stage: "land" },
  statusSince: minutesAgo(26),
  waiting: "landing: in the merge queue",
  doing: {
    kind: "land-wait",
    since: minutesAgo(26),
    note: "in the merge queue",
  },
  retryDueAt: new Date(Date.parse(minutesAgo(0)) + 72_000).toISOString(),
  visits: {
    implement: 1,
    "unit-tests": 1,
    review: 1,
    deliver: 1,
    ship: 1,
    land: 1,
  },
  stageVisits: [
    ...START.map((one) => ({
      ...one,
      startedAt: early(one.startedAt),
      ...(one.endedAt !== undefined && { endedAt: early(one.endedAt) }),
    })),
    visit("deliver", 41, 40, { turns: 1, cost: madeUpCost(0.05) }),
    visit("ship", 40, 39, { turns: 1 }),
    own("land", 26, undefined),
  ],
  createdAt: minutesAgo(92),
  answeredGates: [
    { ...shipped, openedAt: minutesAgo(39), answeredAt: minutesAgo(27) },
  ],
  delivery: PULLED,
});

export const RAN = base("t-cmd1", {
  status: "running",
  stage: "review",
  position: { scopes: [], phase: "stage", stage: "review" },
  visits: { implement: 1, "unit-tests": 1, review: 1 },
  stageVisits: [
    ...START.slice(0, 2),
    visit("review", 27, undefined, { turns: 1 }),
  ],
});

export const LAND_FAILED = base("t-land2", {
  status: "waiting_gate",
  stage: "ship",
  position: { scopes: [], phase: "gate", stage: "ship" },
  visits: {
    implement: 1,
    "unit-tests": 1,
    review: 1,
    deliver: 1,
    ship: 2,
    land: 1,
  },
  stageVisits: [
    ...START,
    visit("deliver", 11, 10, { turns: 1, cost: madeUpCost(0.05) }),
    visit("ship", 10, 9, { turns: 1 }),
    own("land", 8, 4),
    visit("ship", 4, 3, { visit: 2, turns: 1 }),
  ],
  answeredGates: [shipped],
  openGates: [
    madeUpGate(SHOP, "land2", {
      id: "g-ship5",
      taskId: "t-land2",
      stage: "ship",
      gate: "ship",
      question: "Ship this change?",
      presented: `${PULL}\n\nThe landing failed: the merge queue dropped the pull request twice in a row; failed checks: test-windows.\n\nThe index is built at night and swapped when whole.`,
      answers: ["ship", "rework"],
      openedAt: minutesAgo(3),
      answerCommands: ["ofs answer g-ship5 ship", "ofs answer g-ship5 rework"],
    }),
  ],
  delivery: PULLED,
});

export const LONG_TASK = base("t-pull9", {
  status: "waiting_retry",
  stage: "land",
  position: { scopes: [], phase: "stage", stage: "land" },
  waiting: LONG,
  visits: { review: 1, deliver: 1, land: 1 },
  stageVisits: [
    visit("review", 27, 12, {
      reviewer: { adapter: "codex", model: "gpt-terra" },
    }),
    own("deliver", 11, 10),
    own("deliver", 10, 9, { visit: 2 }),
    own("land", 9, undefined),
  ],
});
