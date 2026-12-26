/** Made-up answers for a task that has just begun, goes on after a gate, or has lost its runner. Every name is made up. */
import { madeUpCost, minutesAgo } from "../../data/made-up.ts";
import {
  DONE_VISITS,
  made,
  madeUpTime,
  planGate,
  RUNNING,
  task,
  visit,
} from "./seed.ts";

/** A runner has taken it, and no stage has begun. */
const STARTING = task("t-start1", {
  status: "running",
  createdAt: minutesAgo(0),
  statusSince: minutesAgo(0),
  position: { scopes: [], phase: "stage", stage: "plan" },
  visits: {},
  cost: madeUpCost(null),
  durationMs: 0,
  agentTime: madeUpTime(null),
});

/** It goes on after a gate was answered. */
const RESUMED = task("t-on1", {
  status: "running",
  stage: "implement",
  position: { scopes: ["build"], phase: "stage", stage: "implement" },
  visits: { plan: 1, implement: 1 },
  stageVisits: [
    DONE_VISITS[0] ?? visit("plan", 61, 55),
    visit("implement", 1, undefined, { turns: 1 }),
  ],
  answeredGates: [
    { ...planGate, openedAt: minutesAgo(13), answeredAt: minutesAgo(1) },
  ],
  turnInProgress: {
    kind: "stage",
    sessionKey: "implement-worker",
    attempt: 1,
    stage: "implement",
    worker: "implement-worker",
    model: "sonnet",
    startedAt: minutesAgo(1),
    runtimeAlive: true,
  },
});

const FIRST_ID = "t-first1";
const FIRST_START = minutesAgo(3);

/** Its first turn runs: no turn has ended, and its branch has a name longer than the column. */
const FIRST_TURN = task(FIRST_ID, {
  stage: "plan",
  createdAt: FIRST_START,
  statusSince: FIRST_START,
  stageVisits: [
    visit("plan", 3, undefined, { cost: madeUpCost(null), turns: 0 }),
  ],
  repositories: [
    {
      repository: "example-org/storefront",
      folder: `factories/storefront/workspaces/${FIRST_ID}/storefront`,
      present: true,
      branch: `ofs/X-search-index-that-is-built-at-night-${FIRST_ID}`,
      baseCommit: "1a2b3c4d5e6f70",
      headCommit: "1a2b3c4d5e6f70",
    },
  ],
  cost: madeUpCost(null),
  durationMs: 3 * 60_000,
  agentTime: madeUpTime(null),
  turnInProgress: {
    kind: "stage",
    sessionKey: "plan-worker",
    attempt: 1,
    stage: "plan",
    worker: "plan-worker",
    model: "sonnet",
    startedAt: FIRST_START,
    runtimeAlive: true,
  },
});

const { turnInProgress: TURN } = RUNNING;

/** It was running when its runner was stopped. */
const PAUSED = task("t-paused1", {
  ...RUNNING,
  id: "t-paused1",
  runtimeAlive: false,
  doing: { kind: "offline" },
  ...(TURN !== undefined && {
    turnInProgress: { ...TURN, runtimeAlive: false },
  }),
});

export const EARLY_STATES = {
  firstTurn: made(FIRST_TURN),
  paused: made(PAUSED),
  starting: made(STARTING),
  resumed: made(RESUMED),
} as const;
