/** Made-up answers of the server for the page of a task, one for each state. Every name is made up. */
import type {
  AnsweredGateView,
  GateView,
  StageVisitView,
} from "../../../../src/ui/server/api-types.ts";
import type { TaskMessageView } from "../../../../src/ui/server/api/messages-types.ts";
import type { TaskDetailView, TaskResponse } from "./seed-types.ts";
import {
  madeUpCost,
  madeUpGate,
  madeUpId,
  minutesAgo,
} from "../../data/made-up.ts";
import { messagesPath } from "./messages.ts";
import { aheadOf } from "./seed-ahead.ts";
import { messagesOf, older } from "./seed-reply-to.ts";
import type { MapData } from "./reads.ts";
import { MAP } from "./seed-map.ts";

const SHOP = { id: madeUpId("storefront", 0), name: "storefront" };

/** The path of the made-up factory's map, and of a task. */
export const MAP_PATH = `/api/factory/${SHOP.id}`;
export const taskPath = (id: string) => `/api/task/${id}`;

/** A visit that began and ended that many minutes ago. */
export function visit(
  name: string,
  from: number,
  to: number | undefined,
  other: Partial<StageVisitView> = {},
): StageVisitView {
  const one: StageVisitView = {
    stage: name,
    visit: 1,
    startedAt: minutesAgo(from),
    worker: `${name}-worker`,
    adapter: "claude",
    model: "sonnet",
    checks: [],
    cost: madeUpCost(0.42),
    turns: 2,
    ...other,
  };
  if (to !== undefined) one.endedAt = minutesAgo(to);
  return one;
}

/** The time of that many minutes of agent turns; none where no turn returned. */
export const madeUpTime = (minutes: number | null, notRecorded = 0) => ({
  ms: minutes === null ? null : minutes * 60_000,
  toolMs: minutes === null ? null : minutes * 15_000,
  turns: (minutes === null ? 0 : 6) + notRecorded,
  notRecorded,
});

const check = (name: string, passed: boolean) => ({
  name,
  passed,
  runs: 1,
  failedBefore: false,
});
const inTerminal = (kind: string, name: string) => ({ kind, name, via: "cli" });
export const task = (
  id: string,
  other: Partial<TaskDetailView>,
): TaskDetailView => ({
  factory: SHOP,
  id,
  ticket: "X-search-index",
  name: "search-index",
  title: "Build the search index at night",
  status: "running",
  createdAt: minutesAgo(62),
  statusSince: minutesAgo(12),
  cost: madeUpCost(1.84),
  rework: 0,
  factoryDigest: "4be19c07aa31",
  createdBy: { kind: "person", name: "sam", via: "cli" },
  startedBy: { kind: "manual", by: inTerminal("person", "sam") },
  request:
    "Build the search index at night instead of on every save, and keep the old index until the new one is whole.",
  position: { scopes: [], phase: "stage", stage: "plan" },
  workspace: {
    folder: `factories/${SHOP}/workspaces/${id}`,
    present: true,
  },
  repositories: [
    {
      repository: "example-org/storefront",
      folder: `factories/${SHOP}/workspaces/${id}/storefront`,
      present: true,
      branch: `ofs/${id}`,
      baseCommit: "1a2b3c4d5e6f70",
      headCommit: "9f2c1d7e55aa0b",
    },
  ],
  durationMs: 50 * 60_000,
  agentTime: madeUpTime(38),
  visits: { plan: 1 },
  stageVisits: [],
  openGates: [],
  answeredGates: [],
  finallyProblems: [],
  eventCount: 40,
  documents: [],
  runtimeAlive: true,
  ...other,
});

export const answer = (view: TaskDetailView): TaskResponse => ({
  now: minutesAgo(0),
  task: view,
});

const PLAN = `### Plan

1. Move the build of the index to a nightly job (\`jobs/index.ts\`).
2. Write the new index beside the old one, and swap them when it is whole.
3. Keep the save path: it marks the entry as changed, and no more.

**Risk:** a search between two builds does not find what was saved that day.`;

const shipGate = (id: string, other: Partial<GateView> = {}): GateView =>
  madeUpGate(SHOP, id.slice(2), {
    id: "g-ship1",
    taskId: id,
    taskTitle: "Build the search index at night",
    stage: "review",
    gate: "ship",
    question: "The review found nothing that blocks. Ship this change?",
    presented: PLAN,
    answers: ["approve", "reject"],
    openedAt: minutesAgo(12),
    answerCommands: ["ofs answer g-ship1 approve", "ofs answer g-ship1 reject"],
    ...other,
  });

export const planGate: AnsweredGateView = {
  id: "g-plan1",
  factory: SHOP,
  taskId: "t-wait1",
  taskTitle: "Build the search index at night",
  question: "Is this the plan to build?",
  expectedOutputs: "",
  stage: "plan",
  gate: "approve-plan",
  openedAt: minutesAgo(55),
  answeredAt: minutesAgo(52),
  choice: "approve",
  answerer: "sam",
  actor: { kind: "person", name: "sam", via: "cli" },
};

export const DONE_VISITS = [
  visit("plan", 61, 55, {
    attempts: [
      {
        attempt: 1,
        startedAt: minutesAgo(61),
        endedAt: minutesAgo(55),
        outcome: "accepted",
        summary: "Planned a nightly job and a swap of the two indexes",
      },
    ],
  }),
  visit("implement", 52, 31, {
    checks: [check("typecheck", true), check("unit-tests", true)],
    turns: 5,
    cost: madeUpCost(0.96),
  }),
  visit("unit-tests", 31, 27, { turns: 1, cost: madeUpCost(0.08) }),
];

export const WAITING = task("t-wait1", {
  status: "waiting_gate",
  stage: "review",
  position: { scopes: [], phase: "gate", stage: "review" },
  visits: { plan: 1, implement: 1, "unit-tests": 1, review: 1 },
  stageVisits: [
    ...DONE_VISITS,
    visit("review", 27, 12, {
      reviewer: { adapter: "codex", model: "gpt-terra" },
    }),
  ],
  answeredGates: [planGate],
  openGates: [shipGate("t-wait1")],
});

export const RUNNING = task("t-run1", {
  status: "running",
  stage: "implement",
  position: { scopes: ["build"], phase: "stage", stage: "implement" },
  visits: { plan: 1, implement: 2 },
  stageVisits: [
    visit("plan", 61, 55),
    visit("implement", 52, 40),
    visit("implement", 8, undefined, { visit: 2, turns: 1 }),
  ],
  answeredGates: [planGate],
  doing: {
    kind: "agent",
    since: minutesAgo(8),
    worker: "implement-worker",
    adapter: "claude-code",
    model: "claude-opus-5-6",
    call: {
      kind: "execute",
      what: "npm test -- test/index",
      at: minutesAgo(0.2),
    },
  },
  turnInProgress: {
    kind: "stage",
    sessionKey: "implement-worker",
    attempt: 2,
    stage: "implement",
    worker: "implement-worker",
    model: "sonnet",
    startedAt: minutesAgo(8),
    runtimeAlive: true,
  },
});

const QUEUED = task("t-queue1", {
  status: "queued",
  runtimeAlive: false,
  startedBy: {
    kind: "trigger",
    automation: "nightly-issues",
    key: "issue 214",
  },
  createdBy: { kind: "runtime", name: "nightly-issues", via: "poll" },
  createdAt: minutesAgo(3),
  statusSince: minutesAgo(3),
  position: { scopes: [], phase: "stage" },
  visits: {},
  cost: madeUpCost(null),
  durationMs: 0,
  agentTime: madeUpTime(null),
});

export const HELD = task("t-held1", {
  status: "running",
  stage: "unit-tests",
  position: { scopes: ["build"], phase: "stage", stage: "unit-tests" },
  visits: { plan: 1, implement: 1 },
  stageVisits: DONE_VISITS.slice(0, 2),
  answeredGates: [planGate],
  holds: [
    {
      kind: "no-agent",
      message:
        "Nobody attends the task, and no agent is named that may do the next turn of the worker tester",
      since: minutesAgo(5),
    },
  ],
  factoryNow: "a07d33e2910c",
});

const TESTS = { name: "unit-tests", command: "npm test -- test/index" };

export const FAILED = task("t-fail1", {
  status: "failed",
  stage: "unit-tests",
  statusSince: minutesAgo(9),
  finishedAt: minutesAgo(9),
  failureReason: "the check unit-tests failed 3 times",
  position: { scopes: ["build"], phase: "stage", stage: "unit-tests" },
  visits: { plan: 1, implement: 1, "unit-tests": 1 },
  stageVisits: [
    ...DONE_VISITS.slice(0, 2),
    visit("unit-tests", 31, 9, {
      checks: [check("unit-tests", false)],
      turns: 3,
      cost: madeUpCost(0.31, { notReported: 1 }),
      attempts: [
        {
          attempt: 1,
          startedAt: minutesAgo(31),
          endedAt: minutesAgo(27),
          outcome: "check-failed",
          check: { ...TESTS, exitCode: 1, timedOut: false },
        },
        {
          attempt: 2,
          startedAt: minutesAgo(27),
          endedAt: minutesAgo(22),
          outcome: "cut",
          cut: {
            limit: "stall",
            limitSeconds: 120,
            lastActivity: "running npm test -- test/index",
          },
        },
        {
          attempt: 3,
          startedAt: minutesAgo(22),
          endedAt: minutesAgo(9),
          outcome: "check-failed",
          check: { ...TESTS, exitCode: 1, timedOut: false },
        },
      ],
    }),
  ],
  cost: madeUpCost(1.69, { notReported: 1 }),
  agentTime: madeUpTime(34, 1),
  answeredGates: [planGate],
});

export const CANCELLED = task("t-stop1", {
  status: "cancelled",
  stage: "implement",
  statusSince: minutesAgo(20),
  finishedAt: minutesAgo(20),
  position: { scopes: ["build"], phase: "stage", stage: "implement" },
  visits: { plan: 1, implement: 1 },
  stageVisits: [visit("plan", 61, 55), visit("implement", 52, undefined)],
  answeredGates: [planGate],
  durationMs: 42 * 60_000,
});

const RESOLVED = task("t-fixed1", {
  ...FAILED,
  id: "t-fixed1",
  resolved: {
    commit: "c41a9b2",
    repo: "example-org/storefront",
    note: "Fixed by hand: the test read a clock that the job does not have.",
    by: "human",
    at: minutesAgo(2),
    actor: { kind: "person", name: "sam", via: "cli" },
  },
  stepIns: 1,
  finishedByHand: {
    at: minutesAgo(2),
    commit: "c41a9b2",
    repo: "example-org/storefront",
  },
});

export const COMPLETE = task("t-done1", {
  status: "completed",
  startedBy: { kind: "manual", by: inTerminal("agent", "agent") },
  statusSince: minutesAgo(4),
  finishedAt: minutesAgo(4),
  stage: "deliver",
  position: { scopes: [], phase: "stage", stage: "deliver" },
  visits: { plan: 1, implement: 1, "unit-tests": 1, review: 1, deliver: 1 },
  stageVisits: [
    ...DONE_VISITS,
    visit("review", 27, 12),
    visit("deliver", 8, 4, { turns: 1, cost: madeUpCost(0.05) }),
  ],
  answeredGates: [
    planGate,
    {
      ...planGate,
      id: "g-ship1",
      stage: "review",
      gate: "ship",
      openedAt: minutesAgo(12),
      answeredAt: minutesAgo(8),
    },
  ],
  delivery: {
    url: "https://example.org/example-org/storefront/pull/128",
    number: 128,
    base: "main",
    head: "ofs/t-done1",
    draft: false,
    action: "opened",
  },
  durationMs: 58 * 60_000,
  agentTime: madeUpTime(84),
  cost: madeUpCost(2.31),
});

/** The work was on main before the task began: no pull request, and the commit that holds it. */
function unchanged(): TaskDetailView {
  const { delivery: _none, ...rest } = COMPLETE;
  return {
    ...rest,
    id: "t-done2",
    nothingDelivered: {
      base: "main",
      commit: "8c1d0e47b2a95f3360d1",
      at: minutesAgo(5),
    },
  };
}

const LONG = "a-task-with-a-name-that-does-not-fit-in-any-one-line-of-the-page";

const LONG_NAMES = task("t-long1", {
  ...WAITING,
  id: "t-long1",
  name: LONG,
  ticket: `X-${LONG}`,
  stage: `${LONG}-stage`,
  position: {
    scopes: [`${LONG}-scope`],
    phase: "gate",
    stage: `${LONG}-stage`,
  },
  request: `${LONG} `.repeat(12).trim(),
  stageVisits: [
    visit(`${LONG}-stage`, 30, 12, {
      worker: `${LONG}-worker`,
      model: `${LONG}-model`,
    }),
  ],
  visits: { [`${LONG}-stage`]: 1 },
  repositories: [
    {
      repository: `example-org/${LONG}`,
      folder: `factories/${SHOP}/workspaces/${LONG}/${LONG}`,
      present: true,
      branch: `ofs/${LONG}`,
      baseCommit: "1a2b3c4d5e6f70",
    },
  ],
  answeredGates: [
    { ...planGate, gate: `${LONG}-gate`, choice: LONG, answerer: LONG },
  ],
  openGates: [
    shipGate("t-long1", {
      stage: `${LONG}-stage`,
      gate: `${LONG}-gate`,
      question: `${LONG}? `.repeat(6).trim(),
      answers: [LONG, `${LONG}-too`, "no"],
      answerCommands: [
        `ofs answer g-ship1 ${LONG}`,
        `ofs answer g-ship1 ${LONG}-too`,
        "ofs answer g-ship1 no",
      ],
    }),
  ],
});

/** What a server of an older version says: none of the fields this page takes as optional. */
function fieldsAbsent(): TaskDetailView {
  const {
    ticket: _ticket,
    name: _name,
    statusSince: _since,
    factoryDigest: _digest,
    createdBy: _by,
    startedBy: _started,
    answeredGates: _answered,
    ...rest
  } = WAITING;
  const { answers: _answers, ...gate } = shipGate("t-old1", { presented: "" });
  return {
    ...rest,
    id: "t-old1",
    cost: madeUpCost(null),
    repositories: [],
    stageVisits: rest.stageVisits.map(
      ({ worker: _w, adapter: _a, model: _m, ...one }) => one,
    ),
    openGates: [gate],
  };
}

export interface Made {
  readonly at: string;
  readonly answers: ReadonlyMap<string, object>;
}

/** What the made-up server answers for a task: the task, its messages, and its factory's map. */
export const made = (
  view: TaskDetailView,
  map: MapData = MAP,
  messages?: readonly TaskMessageView[],
): Made => ({
  at: `tasks/${view.id}`,
  answers: new Map<string, object>([
    [taskPath(view.id), answer(view)],
    [messagesPath(view.id), messagesOf(view, messages)],
    [`${taskPath(view.id)}/steps-ahead`, aheadOf(view, map)],
    [MAP_PATH, map],
  ]),
});

export const STATES = {
  waiting: made(WAITING),
  running: made(RUNNING),
  queued: made(QUEUED),
  held: made(HELD),
  failed: made(FAILED),
  cancelled: made(CANCELLED),
  resolved: made(RESOLVED),
  complete: made(COMPLETE),
  unchanged: made(unchanged()),
  longNames: made(LONG_NAMES),
  // The files of the factory do not validate: its map has no blueprint.
  fieldsAbsent: older(made(fieldsAbsent(), {})),
} as const;
