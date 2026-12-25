/** Made-up answers for a task that has just begun, or goes on after a gate. Every name is made up. */
import { madeUpCost, minutesAgo } from "../../data/made-up.ts";
import {
  DONE_VISITS,
  made,
  madeUpTime,
  planGate,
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

export const EARLY_STATES = {
  starting: made(STARTING),
  resumed: made(RESUMED),
} as const;
